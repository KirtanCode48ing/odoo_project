const Expense = require('../models/Expense');
const User = require('../models/User');
const ApprovalRules = require('../models/ApprovalRules');

// @desc    Approve expense
// @route   POST /api/approvals/:expenseId/approve
// @access  Private (Manager/Admin)
const approveExpense = async (req, res) => { 
    try {
        const { comments } = req.body;
        const currentUser = await User.findById(req.user.userId);

        if (!currentUser.canApprove()) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Approval permissions required.' 
            });
        }

        const expense = await Expense.findById(req.params.expenseId)
            .populate('employee', 'firstName lastName email')
            .populate('company', 'name currency');

        if (!expense) {
            return res.status(404).json({ 
                success: false,
                message: 'Expense not found' 
            });
        }

        // Check if user is the current approver
        if (!expense.currentApprover || expense.currentApprover.toString() !== req.user.userId) {
            return res.status(403).json({ 
                success: false,
                message: 'You are not authorized to approve this expense' 
            });
        }

        // Check if expense is in pending status
        if (expense.status !== 'pending' && expense.status !== 'partially_approved') {
            return res.status(400).json({ 
                success: false,
                message: 'Expense is not in pending status' 
            });
        }

        // Approve the expense
        const approved = expense.approveBy(req.user.userId, comments || '');
        
        if (!approved) {
            return res.status(400).json({ 
                success: false,
                message: 'Failed to approve expense' 
            });
        }

        await expense.save();

        res.json({
            success: true,
            message: 'Expense approved successfully',
            expense: {
                id: expense._id,
                status: expense.status,
                approvalProgress: expense.approvalProgress,
                currentApprover: expense.currentApprover,
                approvedAt: new Date()
            }
        });
    } catch (error) {
        console.error('Approve expense error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Reject expense
// @route   POST /api/approvals/:expenseId/reject
// @access  Private (Manager/Admin)
const rejectExpense = async (req, res) => {
    try {
        const { comments } = req.body;
        const currentUser = await User.findById(req.user.userId);

        if (!currentUser.canApprove()) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Approval permissions required.' 
            });
        }

        const expense = await Expense.findById(req.params.expenseId)
            .populate('employee', 'firstName lastName email')
            .populate('company', 'name currency');

        if (!expense) {
            return res.status(404).json({ 
                success: false,
                message: 'Expense not found' 
            });
        }

        // Check if user is the current approver
        if (!expense.currentApprover || expense.currentApprover.toString() !== req.user.userId) {
            return res.status(403).json({ 
                success: false,
                message: 'You are not authorized to reject this expense' 
            });
        }

        // Check if expense is in pending status
        if (expense.status !== 'pending' && expense.status !== 'partially_approved') {
            return res.status(400).json({ 
                success: false,
                message: 'Expense is not in pending status' 
            });
        }

        if (!comments || comments.trim() === '') {
            return res.status(400).json({ 
                success: false,
                message: 'Rejection comments are required' 
            });
        }

        // Reject the expense
        const rejected = expense.rejectBy(req.user.userId, comments);
        
        if (!rejected) {
            return res.status(400).json({ 
                success: false,
                message: 'Failed to reject expense' 
            });
        }

        await expense.save();

        res.json({
            success: true,
            message: 'Expense rejected successfully',
            expense: {
                id: expense._id,
                status: expense.status,
                rejectionReason: expense.rejectionReason,
                rejectedBy: expense.rejectedBy,
                rejectedAt: expense.rejectedAt
            }
        });
    } catch (error) {
        console.error('Reject expense error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get expenses pending approval for current user
// @route   GET /api/approvals/pending
// @access  Private (Manager/Admin)
const getPendingApprovals = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.userId);
        
        if (!currentUser.canApprove()) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Approval permissions required.' 
            });
        }

        const { page = 1, limit = 10 } = req.query;

        const expenses = await Expense.find({
            currentApprover: req.user.userId,
            status: { $in: ['pending', 'partially_approved'] },
            isActive: true
        })
        .populate('employee', 'firstName lastName email department')
        .populate('company', 'name currency')
        .sort({ submissionDate: -1 })
        .limit(limit * 1)
        .skip((page - 1) * limit);

        const total = await Expense.countDocuments({
            currentApprover: req.user.userId,
            status: { $in: ['pending', 'partially_approved'] },
            isActive: true
        });

        res.json({
            success: true,
            expenses,
            pagination: {
                totalPages: Math.ceil(total / limit),
                currentPage: parseInt(page),
                total,
                limit: parseInt(limit)
            }
        });
    } catch (error) {
        console.error('Get pending approvals error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get approval history for current user
// @route   GET /api/approvals/history
// @access  Private (Manager/Admin)
const getApprovalHistory = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.userId);
        
        if (!currentUser.canApprove()) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Approval permissions required.' 
            });
        }

        const { page = 1, limit = 10, status } = req.query;

        let query = {
            'approvalSequence.approver': req.user.userId,
            isActive: true
        };

        if (status) {
            query['approvalSequence.status'] = status;
        }

        const expenses = await Expense.find(query)
            .populate('employee', 'firstName lastName email')
            .populate('company', 'name currency')
            .populate('approvalSequence.approver', 'firstName lastName email')
            .sort({ submissionDate: -1 })
            .limit(limit * 1)
            .skip((page - 1) * limit);

        const total = await Expense.countDocuments(query);

        res.json({
            success: true,
            expenses,
            pagination: {
                totalPages: Math.ceil(total / limit),
                currentPage: parseInt(page),
                total,
                limit: parseInt(limit)
            }
        });
    } catch (error) {
        console.error('Get approval history error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get approval history for specific expense
// @route   GET /api/approvals/:expenseId/history
// @access  Private
const getExpenseApprovalHistory = async (req, res) => {
    try {
        const expense = await Expense.findById(req.params.expenseId)
            .populate('approvalSequence.approver', 'firstName lastName email role');

        if (!expense) {
            return res.status(404).json({ 
                success: false,
                message: 'Expense not found' 
            });
        }

        // Check if user can view this expense
        const currentUser = await User.findById(req.user.userId);
        const canView = expense.employee.toString() === req.user.userId ||
                       currentUser.isAdmin() ||
                       (currentUser.isManager() && expense.employee.manager && 
                        expense.employee.manager.toString() === req.user.userId);

        if (!canView) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied' 
            });
        }

        const approvalHistory = expense.getApprovalHistory();

        res.json({ 
            success: true,
            approvalHistory 
        });
    } catch (error) {
        console.error('Get expense approval history error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Create approval rule
// @route   POST /api/approvals/rules
// @access  Private (Admin)
const createApprovalRule = async (req, res) => {
    try {
        const ruleData = {
            ...req.body,
            company: req.user.company,
            createdBy: req.user.userId
        };

        const rule = new ApprovalRules(ruleData);
        await rule.save();

        res.status(201).json({
            success: true,
            message: 'Approval rule created successfully',
            rule
        });
    } catch (error) {
        console.error('Create approval rule error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get approval rules for company
// @route   GET /api/approvals/rules
// @access  Private (Admin)
const getApprovalRules = async (req, res) => {
    try {
        const rules = await ApprovalRules.findByCompany(req.user.company);

        res.json({ 
            success: true,
            rules,
            count: rules.length
        });
    } catch (error) {
        console.error('Get approval rules error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Update approval rule
// @route   PUT /api/approvals/rules/:id
// @access  Private (Admin)
const updateApprovalRule = async (req, res) => {
    try {
        const rule = await ApprovalRules.findById(req.params.id);
        if (!rule) {
            return res.status(404).json({ 
                success: false,
                message: 'Approval rule not found' 
            });
        }

        if (rule.company.toString() !== req.user.company) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Different company.' 
            });
        }

        const updateData = {
            ...req.body,
            lastModifiedBy: req.user.userId,
            version: rule.version + 1
        };

        Object.assign(rule, updateData);
        await rule.save();

        res.json({
            success: true,
            message: 'Approval rule updated successfully',
            rule
        });
    } catch (error) {
        console.error('Update approval rule error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Delete approval rule
// @route   DELETE /api/approvals/rules/:id
// @access  Private (Admin)
const deleteApprovalRule = async (req, res) => {
    try {
        const rule = await ApprovalRules.findById(req.params.id);
        if (!rule) {
            return res.status(404).json({ 
                success: false,
                message: 'Approval rule not found' 
            });
        }

        if (rule.company.toString() !== req.user.company) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Different company.' 
            });
        }

        rule.isActive = false;
        await rule.save();

        res.json({ 
            success: true,
            message: 'Approval rule deactivated successfully' 
        });
    } catch (error) {
        console.error('Delete approval rule error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get approval statistics for current user
// @route   GET /api/approvals/statistics
// @access  Private (Manager/Admin)
const getApprovalStatistics = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.userId);
        
        if (!currentUser.canApprove()) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Approval permissions required.' 
            });
        }

        const stats = await Expense.aggregate([
            {
                $match: {
                    'approvalSequence.approver': req.user.userId,
                    isActive: true
                }
            },
            {
                $unwind: '$approvalSequence'
            },
            {
                $match: {
                    'approvalSequence.approver': req.user.userId
                }
            },
            {
                $group: {
                    _id: '$approvalSequence.status',
                    count: { $sum: 1 }
                }
            }
        ]);

        const totalApprovals = await Expense.countDocuments({
            'approvalSequence.approver': req.user.userId,
            isActive: true
        });

        res.json({
            success: true,
            statistics: stats,
            totalApprovals
        });
    } catch (error) {
        console.error('Get approval statistics error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

module.exports = {
    approveExpense,
    rejectExpense,
    getPendingApprovals,
    getApprovalHistory,
    getExpenseApprovalHistory,
    createApprovalRule,
    getApprovalRules,
    updateApprovalRule,
    deleteApprovalRule,
    getApprovalStatistics
};










const Expense = require('../models/Expense');
const User = require('../models/User');
const Company = require('../models/Company');
const ApprovalRules = require('../models/ApprovalRules');
const { convertExpenseToCompanyCurrency } = require('../utils/currencyConverter');
const { validateExpenseData, validateAmount, validateCurrencyCode } = require('../validators/validators');

// @desc    Submit new expense
// @route   POST /api/expenses
// @access  Private (Employee) 
const submitExpense = async (req, res) => {
    try {
        const { amount, currency, category, description, expenseDate } = req.body;

        // Validate expense data
        const expenseValidation = validateExpenseData({ amount, currency, category, description });
        if (!expenseValidation.isValid) {
            return res.status(400).json({ 
                success: false,
                message: 'Validation failed',
                errors: expenseValidation.errors
            });
        }

        // Get user and company
        const user = await User.findById(req.user.userId);
        const company = await Company.findById(req.user.company);

        if (!user || !company) {
            return res.status(404).json({ 
                success: false,
                message: 'User or company not found' 
            });
        }

        // Create expense
        const expense = new Expense({
            employee: req.user.userId,
            company: req.user.company,
            amount,
            currency,
            category,
            description,
            expenseDate: expenseDate || new Date()
        });

        // Find applicable approval rules
        const rules = await ApprovalRules.findApplicableRules(expense);
        
        if (rules.length > 0) {
            // Apply the highest priority rule
            const rule = rules[0];
            
            if (rule.isPercentageRule) {
                const approvers = rule.getPercentageApprovers();
                approvers.forEach((approver, index) => {
                    expense.addApprover(approver, index + 1);
                });
            } else if (rule.isSpecificApproverRule) {
                const approvers = rule.getRequiredApprovers();
                approvers.forEach((approver, index) => {
                    expense.addApprover(approver, index + 1);
                });
            } else if (rule.isHybridRule) {
                const hybridApprovers = rule.getHybridApprovers();
                // Add percentage approvers
                hybridApprovers.percentageApprovers.forEach((approver, index) => {
                    expense.addApprover(approver, index + 1);
                });
                // Add required approvers
                hybridApprovers.requiredApprovers.forEach((approver, index) => {
                    expense.addApprover(approver, hybridApprovers.percentageApprovers.length + index + 1);
                });
            } else if (rule.isSequentialRule) {
                const sequentialApprovers = rule.getSequentialApprovers();
                sequentialApprovers.forEach(approver => {
                    expense.addApprover(approver.approver, approver.sequence);
                });
            }
        } else {
            // Default approval: manager approval if user has manager
            if (user.manager) {
                expense.addApprover(user.manager, 1);
            } else {
                // If no manager, go to admin
                expense.addApprover(company.admin, 1);
            }
        }

        await expense.save();

        res.status(201).json({
            success: true,
            message: 'Expense submitted successfully',
            expense: {
                id: expense._id,
                amount: expense.amount,
                currency: expense.currency,
                category: expense.category,
                description: expense.description,
                status: expense.status,
                currentApprover: expense.currentApprover,
                submissionDate: expense.submissionDate
            }
        });
    } catch (error) {
        console.error('Submit expense error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get user's expenses
// @route   GET /api/expenses
// @access  Private
const getExpenses = async (req, res) => {
    try {
        const { status, page = 1, limit = 10 } = req.query;
        const currentUser = await User.findById(req.user.userId);

        let query = { employee: req.user.userId, isActive: true };
        
        if (status) {
            query.status = status;
        }

        const expenses = await Expense.find(query)
            .populate('currentApprover', 'firstName lastName email')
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
        console.error('Get expenses error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get expense by ID
// @route   GET /api/expenses/:id
// @access  Private
const getExpenseById = async (req, res) => {
    try {
        const expense = await Expense.findById(req.params.id)
            .populate('employee', 'firstName lastName email department')
            .populate('currentApprover', 'firstName lastName email')
            .populate('company', 'name currency')
            .populate('approvalSequence.approver', 'firstName lastName email role');

        if (!expense) {
            return res.status(404).json({ 
                success: false,
                message: 'Expense not found' 
            });
        }

        // Check if user can view this expense
        const currentUser = await User.findById(req.user.userId);
        const canView = expense.employee._id.toString() === req.user.userId ||
                       currentUser.isAdmin() ||
                       (currentUser.isManager() && expense.employee.manager && 
                        expense.employee.manager.toString() === req.user.userId);

        if (!canView) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied' 
            });
        }

        res.json({ 
            success: true,
            expense 
        });
    } catch (error) {
        console.error('Get expense error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Update expense (only if pending)
// @route   PUT /api/expenses/:id
// @access  Private (Employee)
const updateExpense = async (req, res) => {
    try {
        const { amount, currency, category, description, expenseDate } = req.body;

        const expense = await Expense.findById(req.params.id);
        if (!expense) {
            return res.status(404).json({ 
                success: false,
                message: 'Expense not found' 
            });
        }

        // Check if user owns this expense
        if (expense.employee.toString() !== req.user.userId) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. You can only update your own expenses.' 
            });
        }

        // Check if expense can be updated (only pending expenses)
        if (expense.status !== 'pending') {
            return res.status(400).json({ 
                success: false,
                message: 'Only pending expenses can be updated' 
            });
        }

        // Validation
        if (amount && amount <= 0) {
            return res.status(400).json({ 
                success: false,
                message: 'Amount must be greater than 0' 
            });
        }

        // Update fields
        if (amount) expense.amount = amount;
        if (currency) expense.currency = currency;
        if (category) expense.category = category;
        if (description) expense.description = description;
        if (expenseDate) expense.expenseDate = expenseDate;

        await expense.save();

        res.json({ 
            success: true,
            message: 'Expense updated successfully', 
            expense: {
                id: expense._id,
                amount: expense.amount,
                currency: expense.currency,
                category: expense.category,
                description: expense.description,
                status: expense.status
            }
        });
    } catch (error) {
        console.error('Update expense error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Delete expense (only if pending)
// @route   DELETE /api/expenses/:id
// @access  Private (Employee)
const deleteExpense = async (req, res) => {
    try {
        const expense = await Expense.findById(req.params.id);
        if (!expense) {
            return res.status(404).json({ 
                success: false,
                message: 'Expense not found' 
            });
        }

        // Check if user owns this expense
        if (expense.employee.toString() !== req.user.userId) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. You can only delete your own expenses.' 
            });
        }

        // Check if expense can be deleted (only pending expenses)
        if (expense.status !== 'pending') {
            return res.status(400).json({ 
                success: false,
                message: 'Only pending expenses can be deleted' 
            });
        }

        // Soft delete
        expense.isActive = false;
        await expense.save();

        res.json({ 
            success: true,
            message: 'Expense deleted successfully' 
        });
    } catch (error) {
        console.error('Delete expense error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get all company expenses
// @route   GET /api/expenses/company/all
// @access  Private (Admin/Manager)
const getCompanyExpenses = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.userId);
        
        if (!currentUser.isAdmin() && !currentUser.isManager()) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Admin or Manager role required.' 
            });
        }

        const { status, page = 1, limit = 10 } = req.query;
        
        let query = { company: req.user.company, isActive: true };
        
        if (status) {
            query.status = status;
        }

        // If manager, only show team expenses
        if (currentUser.isManager() && !currentUser.isAdmin()) {
            const teamMembers = await currentUser.getTeamMembers();
            const teamMemberIds = teamMembers.map(member => member._id);
            query.employee = { $in: teamMemberIds };
        }

        const expenses = await Expense.find(query)
            .populate('employee', 'firstName lastName email department')
            .populate('currentApprover', 'firstName lastName email')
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
        console.error('Get company expenses error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get expenses pending approval for current user
// @route   GET /api/expenses/pending/approval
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

        const expenses = await Expense.findPendingForApprover(req.user.userId);

        res.json({ 
            success: true,
            expenses,
            count: expenses.length
        });
    } catch (error) {
        console.error('Get pending expenses error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get expense statistics
// @route   GET /api/expenses/statistics
// @access  Private
const getExpenseStatistics = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.userId);
        
        let query = { isActive: true };
        
        if (currentUser.isEmployee()) {
            query.employee = req.user.userId;
        } else if (currentUser.isManager() && !currentUser.isAdmin()) {
            const teamMembers = await currentUser.getTeamMembers();
            const teamMemberIds = teamMembers.map(member => member._id);
            query.employee = { $in: teamMemberIds };
        } else {
            query.company = req.user.company;
        }

        const stats = await Expense.aggregate([
            { $match: query },
            {
                $group: {
                    _id: '$status',
                    count: { $sum: 1 },
                    totalAmount: { $sum: '$amount' }
                }
            }
        ]);

        const totalExpenses = await Expense.countDocuments(query);
        const totalAmount = await Expense.aggregate([
            { $match: query },
            { $group: { _id: null, total: { $sum: '$amount' } } }
        ]);

        res.json({
            success: true,
            statistics: stats,
            summary: {
                totalExpenses,
                totalAmount: totalAmount[0]?.total || 0
            }
        });
    } catch (error) {
        console.error('Get statistics error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

module.exports = {
    submitExpense,
    getExpenses,
    getExpenseById,
    updateExpense,
    deleteExpense,
    getCompanyExpenses,
    getPendingApprovals,
    getExpenseStatistics
};

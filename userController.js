const User = require('../models/User');
const Company = require('../models/Company');

// @desc    Get current user profile
// @route   GET /api/users/profile
// @access  Private
const getProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user.userId)
            .populate('company', 'name currency country')
            .populate('manager', 'firstName lastName email')
            .select('-password');

        if (!user) {
            return res.status(404).json({ 
                success: false,
                message: 'User not found' 
            });
        }

        res.json({ 
            success: true,
            user 
        });
    } catch (error) {
        console.error('Get profile error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
const updateProfile = async (req, res) => {
    try {
        const { firstName, lastName, phone, department, position, preferences } = req.body;
        
        const user = await User.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ 
                success: false,
                message: 'User not found' 
            });
        }

        // Update allowed fields
        if (firstName) user.firstName = firstName;
        if (lastName) user.lastName = lastName;
        if (phone) user.profile.phone = phone;
        if (department) user.profile.department = department;
        if (position) user.profile.position = position;
        if (preferences) {
            user.preferences = { ...user.preferences, ...preferences };
        }

        await user.save();

        res.json({ 
            success: true,
            message: 'Profile updated successfully', 
            user: {
                id: user._id,
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email,
                profile: user.profile,
                preferences: user.preferences
            }
        });
    } catch (error) {
        console.error('Update profile error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get all users in company
// @route   GET /api/users
// @access  Private (Admin/Manager)
const getUsers = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.userId);
        
        if (!currentUser.isAdmin() && !currentUser.isManager()) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Admin or Manager role required.' 
            });
        }

        let users;
        if (currentUser.isAdmin()) {
            // Admin can see all users in company
            users = await User.findByCompany(req.user.company)
                .populate('manager', 'firstName lastName email')
                .select('-password');
        } else {
            // Manager can see their team members
            users = await currentUser.getTeamMembers();
        }

        res.json({ 
            success: true,
            users,
            count: users.length
        });
    } catch (error) {
        console.error('Get users error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Create new user
// @route   POST /api/users
// @access  Private (Admin)
const createUser = async (req, res) => {
    try {
        const { firstName, lastName, email, password, role, manager, isManagerApprover, department, position } = req.body;

        // Validation
        if (!firstName || !lastName || !email || !password) {
            return res.status(400).json({ 
                success: false,
                message: 'First name, last name, email, and password are required' 
            });
        }

        // Check if user already exists
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ 
                success: false,
                message: 'User already exists with this email' 
            });
        }

        // Validate manager if provided
        if (manager) {
            const managerUser = await User.findById(manager);
            if (!managerUser || managerUser.company.toString() !== req.user.company) {
                return res.status(400).json({ 
                    success: false,
                    message: 'Invalid manager selected' 
                });
            }
        }

        // Validate role
        const validRoles = ['admin', 'manager', 'employee'];
        if (role && !validRoles.includes(role)) {
            return res.status(400).json({ 
                success: false,
                message: 'Invalid role. Must be admin, manager, or employee' 
            });
        }

        const user = new User({
            firstName,
            lastName,
            email,
            password,
            role: role || 'employee',
            company: req.user.company,
            manager: manager || null,
            isManagerApprover: isManagerApprover || false,
            profile: {
                department: department || '',
                position: position || ''
            }
        });

        await user.save();

        res.status(201).json({
            success: true,
            message: 'User created successfully',
            user: {
                id: user._id,
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email,
                role: user.role,
                isManagerApprover: user.isManagerApprover,
                department: user.profile.department,
                position: user.profile.position
            }
        });
    } catch (error) {
        console.error('Create user error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get user by ID
// @route   GET /api/users/:id
// @access  Private
const getUserById = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.userId);
        const targetUser = await User.findById(req.params.id)
            .populate('manager', 'firstName lastName email')
            .select('-password');

        if (!targetUser) {
            return res.status(404).json({ 
                success: false,
                message: 'User not found' 
            });
        }

        // Check if user can view this profile
        if (targetUser.company.toString() !== req.user.company) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Different company.' 
            });
        }

        // Non-admin/manager can only view their own profile
        if (!currentUser.isAdmin() && !currentUser.isManager() && targetUser._id.toString() !== req.user.userId) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. You can only view your own profile.' 
            });
        }

        res.json({ 
            success: true,
            user: targetUser 
        });
    } catch (error) {
        console.error('Get user error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Update user
// @route   PUT /api/users/:id
// @access  Private (Admin)
const updateUser = async (req, res) => {
    try {
        const { firstName, lastName, role, manager, isManagerApprover, isActive, department, position } = req.body;

        const user = await User.findById(req.params.id);
        if (!user) {
            return res.status(404).json({ 
                success: false,
                message: 'User not found' 
            });
        }

        if (user.company.toString() !== req.user.company) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Different company.' 
            });
        }

        // Validate role if provided
        if (role) {
            const validRoles = ['admin', 'manager', 'employee'];
            if (!validRoles.includes(role)) {
                return res.status(400).json({ 
                    success: false,
                    message: 'Invalid role. Must be admin, manager, or employee' 
                });
            }
        }

        // Update fields
        if (firstName) user.firstName = firstName;
        if (lastName) user.lastName = lastName;
        if (role) user.role = role;
        if (manager !== undefined) user.manager = manager;
        if (isManagerApprover !== undefined) user.isManagerApprover = isManagerApprover;
        if (isActive !== undefined) user.isActive = isActive;
        if (department) user.profile.department = department;
        if (position) user.profile.position = position;

        await user.save();

        res.json({ 
            success: true,
            message: 'User updated successfully', 
            user: {
                id: user._id,
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email,
                role: user.role,
                isManagerApprover: user.isManagerApprover,
                isActive: user.isActive,
                profile: user.profile
            }
        });
    } catch (error) {
        console.error('Update user error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Delete user (soft delete)
// @route   DELETE /api/users/:id
// @access  Private (Admin)
const deleteUser = async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) {
            return res.status(404).json({ 
                success: false,
                message: 'User not found' 
            });
        }

        if (user.company.toString() !== req.user.company) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Different company.' 
            });
        }

        // Don't allow admin to delete themselves
        if (user._id.toString() === req.user.userId) {
            return res.status(400).json({ 
                success: false,
                message: 'Cannot delete your own account' 
            });
        }

        // Soft delete by setting isActive to false
        user.isActive = false;
        await user.save();

        res.json({ 
            success: true,
            message: 'User deactivated successfully' 
        });
    } catch (error) {
        console.error('Delete user error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Get team members
// @route   GET /api/users/team
// @access  Private (Manager)
const getTeamMembers = async (req, res) => {
    try {
        const currentUser = await User.findById(req.user.userId);
        
        if (!currentUser.isManager()) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Manager role required.' 
            });
        }

        const teamMembers = await currentUser.getTeamMembers();

        res.json({ 
            success: true,
            teamMembers,
            count: teamMembers.length
        });
    } catch (error) {
        console.error('Get team error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

// @desc    Change user role
// @route   PUT /api/users/:id/role
// @access  Private (Admin)
const changeUserRole = async (req, res) => {
    try {
        const { role } = req.body;
        const validRoles = ['admin', 'manager', 'employee'];

        if (!role || !validRoles.includes(role)) {
            return res.status(400).json({ 
                success: false,
                message: 'Valid role is required (admin, manager, or employee)' 
            });
        }

        const user = await User.findById(req.params.id);
        if (!user) {
            return res.status(404).json({ 
                success: false,
                message: 'User not found' 
            });
        }

        if (user.company.toString() !== req.user.company) {
            return res.status(403).json({ 
                success: false,
                message: 'Access denied. Different company.' 
            });
        }

        user.role = role;
        await user.save();

        res.json({ 
            success: true,
            message: 'User role updated successfully', 
            user: {
                id: user._id,
                firstName: user.firstName,
                lastName: user.lastName,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        console.error('Update role error:', error);
        res.status(500).json({ 
            success: false,
            message: 'Server error',
            error: process.env.NODE_ENV === 'development' ? error.message : 'Internal server error'
        });
    }
};

module.exports = {
    getProfile,
    updateProfile,
    getUsers,
    createUser,
    getUserById,
    updateUser,
    deleteUser,
    getTeamMembers,
    changeUserRole
};


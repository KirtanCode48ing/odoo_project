const jwt = require('jsonwebtoken');
const User = require('../models/User');

// JWT Authentication Middleware
const authenticateToken = async (req, res, next) => {
    try {
        const authHeader = req.headers['authorization'];
        const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

        if (!token) {
            return res.status(401).json({ message: 'Access token required' });
        }

        // Verify token
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        
        // Find user
        const user = await User.findById(decoded.userId);
        if (!user || !user.isActive) {
            return res.status(401).json({ message: 'Invalid or expired token' });
        }

        // Add user info to request
        req.user = {
            userId: user._id,
            role: user.role,
            company: user.company,
            email: user.email
        };

        next();
    } catch (error) {
        console.error('Authentication error:', error);
        
        if (error.name === 'JsonWebTokenError') {
            return res.status(401).json({ message: 'Invalid token' });
        } else if (error.name === 'TokenExpiredError') {
            return res.status(401).json({ message: 'Token expired' });
        }
        
        return res.status(500).json({ message: 'Authentication failed' });
    }
};

// Role-based authorization middleware
const authorize = (...roles) => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ message: 'Authentication required' });
        }

        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ 
                message: 'Access denied. Required role: ' + roles.join(' or '),
                requiredRoles: roles,
                userRole: req.user.role
            });
        }

        next();
    };
};

// Admin only middleware
const requireAdmin = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ message: 'Authentication required' });
    }

    if (req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Admin access required' });
    }

    next();
};

// Manager or Admin middleware
const requireManager = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ message: 'Authentication required' });
    }

    if (!['admin', 'manager'].includes(req.user.role)) {
        return res.status(403).json({ message: 'Manager or Admin access required' });
    }

    next();
};

// Employee or higher middleware
const requireEmployee = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ message: 'Authentication required' });
    }

    if (!['admin', 'manager', 'employee'].includes(req.user.role)) {
        return res.status(403).json({ message: 'Employee access required' });
    }

    next();
};

// Check if user can approve expenses
const canApprove = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({ message: 'Authentication required' });
        }

        const user = await User.findById(req.user.userId);
        if (!user) {
            return res.status(401).json({ message: 'User not found' });
        }

        if (!user.canApprove()) {
            return res.status(403).json({ message: 'Approval access denied' });
        }

        next();
    } catch (error) {
        console.error('Can approve check error:', error);
        return res.status(500).json({ message: 'Authorization check failed' });
    }
};

// Check if user owns resource or is admin
const checkOwnershipOrAdmin = (resourceUserIdField = 'userId') => {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ message: 'Authentication required' });
        }

        // Admin can access any resource
        if (req.user.role === 'admin') {
            return next();
        }

        // Check if user owns the resource
        const resourceUserId = req.params[resourceUserIdField] || req.body[resourceUserIdField];
        if (resourceUserId && resourceUserId.toString() === req.user.userId.toString()) {
            return next();
        }

        return res.status(403).json({ message: 'Access denied' });
    };
};

// Check if user belongs to same company
const checkSameCompany = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({ message: 'Authentication required' });
        }

        // Get resource ID from params or body
        const resourceId = req.params.id || req.params.userId || req.body.userId;
        if (!resourceId) {
            return res.status(400).json({ message: 'Resource ID required' });
        }

        // Check if it's a user resource
        const user = await User.findById(resourceId);
        if (user && user.company.toString() !== req.user.company.toString()) {
            return res.status(403).json({ message: 'Access denied - different company' });
        }

        next();
    } catch (error) {
        console.error('Same company check error:', error);
        return res.status(500).json({ message: 'Authorization check failed' });
    }
};

// Optional authentication middleware (doesn't fail if no token)
const optionalAuth = async (req, res, next) => {
    try {
        const authHeader = req.headers['authorization'];
        const token = authHeader && authHeader.split(' ')[1];

        if (token) {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const user = await User.findById(decoded.userId);
            
            if (user && user.isActive) {
                req.user = {
                    userId: user._id,
                    role: user.role,
                    company: user.company,
                    email: user.email
                };
            }
        }

        next();
    } catch (error) {
        // Continue without authentication if token is invalid
        next();
    }
};

module.exports = {
    authenticateToken,
    authorize,
    requireAdmin,
    requireManager,
    requireEmployee,
    canApprove,
    checkOwnershipOrAdmin,
    checkSameCompany,
    optionalAuth
};


# Role-Based Access Control Implementation

## Overview
The CRM system now implements role-based access control with two distinct user roles:

### Admin Users
- **Full system access** with lead management capabilities
- Can **upload leads** via CSV/Excel files
- Can **divide leads** among regular users
- Can **view all leads** in the system
- Can **assign leads** to specific users
- Access to all dashboard features (Analytics, Reports, Companies, etc.)

### Regular Users
- **Limited access** to assigned leads only
- Can **view and manage** only their assigned leads
- Can **update status** of their own leads in the pipeline
- **Cannot upload** new leads
- **Cannot divide** leads among users
- Limited dashboard access (Dashboard, My Leads, Notifications, Reminders)

## Implementation Details

### Backend Changes
1. **Lead Endpoints** (`/api/leads`)
   - Added role-based filtering
   - Admin: Returns all leads
   - User: Returns only assigned leads

2. **Bulk Operations** (`/api/leads/bulk-update`, `/api/leads`)
   - Restricted to admin users only
   - Added `userRole` validation

3. **Lead Status Updates** (`/api/leads/:id/status`)
   - Users can only update their own leads
   - Admins can update any lead

4. **New Endpoint** (`/api/leads/assign`)
   - Admin-only endpoint for assigning leads to users

### Frontend Changes
1. **LeadPipeline Component**
   - Conditional rendering based on user role
   - Upload and divide buttons only visible to admins
   - Lead assignment controls only for admins

2. **DashboardLayout Component**
   - Dynamic sidebar navigation based on role
   - Different menu items for admin vs user

3. **Login Component**
   - Proper user ID storage for role validation

## Default Credentials

### Admin Account
- **Email**: admin@example.com
- **Password**: admin123
- **Capabilities**: Full system access, lead upload/division

### User Account
- **Email**: user@example.com
- **Password**: password123
- **Capabilities**: View assigned leads only

## Database Schema
The `leads` table includes an `owner` field that stores the user ID of the assigned user:

```sql
CREATE TABLE leads (
    id SERIAL PRIMARY KEY,
    name TEXT,
    company TEXT,
    status TEXT,
    owner TEXT,  -- User ID of assigned user
    contact TEXT,
    value NUMERIC,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

## API Endpoints

### Lead Management
- `GET /api/leads?role=admin` - Get all leads (admin only)
- `GET /api/leads?username={userId}&role=user` - Get user's assigned leads
- `POST /api/leads` - Upload leads (admin only)
- `PUT /api/leads/bulk-update` - Bulk update leads (admin only)
- `POST /api/leads/assign` - Assign leads to users (admin only)

### Authentication
- `POST /api/login` - User authentication
- Returns user object with role information

## Testing
Run the test script to verify role-based functionality:

```bash
node test-role-access.js
```

This will test:
- Admin and user login
- Role-based lead access
- Upload restrictions
- Permission validation

## Security Features
1. **Server-side validation** of user roles
2. **Permission checks** on all lead operations
3. **User ownership validation** for lead updates
4. **Restricted API endpoints** based on role
5. **Frontend UI restrictions** based on role

## Usage Flow

### Admin Workflow
1. Login as admin
2. Upload leads via CSV/Excel
3. Divide leads among users automatically or manually assign
4. Monitor all leads in pipeline
5. Access full analytics and reports

### User Workflow
1. Login as regular user
2. View assigned leads in pipeline
3. Update lead status as work progresses
4. Access notifications and reminders
5. Limited to assigned leads only
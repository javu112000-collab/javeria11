import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { Link, useNavigate } from "react-router-dom";
import { Line, Bar } from 'react-chartjs-2';
import { FiUsers, FiTrendingUp, FiDollarSign, FiBell, FiMessageCircle, FiPieChart, FiSettings, FiSliders, FiCamera, FiUploadCloud } from 'react-icons/fi';
import {
  Chart as ChartJS,
  LineElement,
  PointElement,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
} from 'chart.js';
import ActivityTracker from "./pages/ActivityTracker";
import Analytics, { sampleTrend } from "./pages/Analytics";
import { ActiveCompanies } from "./pages/companies";
import Compliances from "./pages/Compliances";
import Contacts from "./pages/Contacts";
import Notifications from "./pages/Notifications";
import LeadPipeline, { getMarketingLeadsCount } from "./pages/LeadPipeline";
import Reminders from "./pages/Reminders";
import Reports from "./pages/Reports";
import MagicBento from "./components/MagicBento";
import { fetchRecentLeads } from "./services/api";

ChartJS.register(LineElement, PointElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend);

// ...existing code...

const eventsChartOptions = {
  responsive: true,
  plugins: {
    legend: { display: true },
    tooltip: { enabled: true },
  },
  hover: {
    mode: 'nearest',
    intersect: true,
  },
  scales: {
    x: { grid: { color: '#444' }, ticks: { color: '#ccc' } },
    y: { beginAtZero: true, grid: { color: '#444' }, ticks: { color: '#ccc' } },
  },
};

const salesChartOptions = {
  responsive: true,
  plugins: {
    legend: { display: true },
    tooltip: { enabled: true },
  },
  hover: {
    mode: 'nearest',
    intersect: true,
  },
  scales: {
    x: { grid: { color: '#444' }, ticks: { color: '#ccc' } },
    y: { beginAtZero: true, grid: { color: '#444' }, ticks: { color: '#ccc' } },
  },
};

const sidebarLinks = [
  { to: "/dashboard", label: "Dashboard" }, // Always first
  { to: "/activity", label: "Activity Tracker", component: ActivityTracker },
  { to: "/analytics", label: "Analytics", component: Analytics },
  { to: "/companies", label: "Companies", component: ActiveCompanies },
  { to: "/compliances", label: "Compliances", component: Compliances },
  { to: "/contacts", label: "Contacts", component: Contacts },
  { to: "/notifications", label: "Notifications", component: Notifications },
  { to: "/pipeline", label: "Lead Status Pipeline", component: LeadPipeline },
  { to: "/reminders", label: "Reminders", component: Reminders },
  { to: "/reports", label: "Reports", component: Reports },
];

const Dashboard = () => {
  // Explicit API base used for critical operations to avoid dev-server/proxy confusion
  const API_BASE = process.env.REACT_APP_API_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:5000' : '');
  // Data states for backend-fetched content
  const [recentActivities, setRecentActivities] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [pendingUsers, setPendingUsers] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [activeUsers, setActiveUsers] = useState([]);
  const [activeLoading, setActiveLoading] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState(null);
  const [showNotificationsDropdown, setShowNotificationsDropdown] = useState(false);
  const [showRemindersDropdown, setShowRemindersDropdown] = useState(false);
  const [showSettingsDropdown, setShowSettingsDropdown] = useState(false);
  const [showSettingsSaved, setShowSettingsSaved] = useState(false);
  const [kpiData, setKpiData] = useState({ revenue: 1250000, leads: 342, conversion: 68, companies: 23, outstandingPayments: 45000, summaryReport: "Your CRM is performing above industry average. Conversion rates are up 8% this quarter. Keep up the great work!" });
  const [metrics, setMetrics] = useState({ esg: 92, tasks: 8, compliance: 87, tickets: 3, contacts: 156 });

  // Chart data states with dummy data
  const [salesChartData, setSalesChartData] = useState({
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
    datasets: [{
      label: 'Revenue Trend',
      data: [300000, 420000, 380000, 450000, 520000, 480000],
      borderColor: '#00ADB5',
      backgroundColor: 'rgba(0,173,181,0.15)',
      fill: true,
      tension: 0.3,
    }]
  });
  const [eventsChartData, setEventsChartData] = useState({
    labels: ['Email', 'Website', 'Referral', 'Social Media', 'Direct'],
    datasets: [{
      label: 'Leads by Source',
      data: [85, 120, 45, 67, 25],
      backgroundColor: ['#00ADB5', '#FF5722', '#A78BFA', '#22d3ee', '#F59E42'],
      borderColor: ['#00ADB5', '#FF5722', '#A78BFA', '#22d3ee', '#F59E42'],
      borderWidth: 1,
    }]
  });

  const [activeTab, setActiveTab] = useState("dashboard");
  // Sync activeTab from current location pathname on mount (so back/refresh keeps correct active state)
  useEffect(() => {
    try {
      const path = window.location.pathname || '/dashboard';
      const key = path === '/' ? 'dashboard' : path.replace('/', '');
      setActiveTab(key.replace('/', ''));
    } catch (e) {
      console.error('Error setting active tab:', e);
    }
  }, []);
  const [search, setSearch] = useState("");
  const [globalResults, setGlobalResults] = useState({});
  const [loadingSearch, setLoadingSearch] = useState(false);
  const searchTimeout = useRef();
  const navigate = useNavigate();

  // Always get username and role from localStorage at the top
  const role = localStorage.getItem("role") || "user";
  // Keep a local state for display name so settings changes reflect immediately
  const [usernameState, setUsernameState] = useState(() => localStorage.getItem("username") || (role === "admin" ? "Admin" : "User"));
  const username = usernameState;
  // Profile image state and other UI fields
  const [email, setEmail] = useState(localStorage.getItem('email') || '');
  const [typedText, setTypedText] = useState('');
  const [themeColor, setThemeColor] = useState(localStorage.getItem('themeColor') || '#00ADB5');
  const [profileImage, setProfileImage] = useState(localStorage.getItem('profileImage') || 'https://randomuser.me/api/portraits/men/32.jpg');

  // Sync profile image from localStorage on mount
  useEffect(() => {
    setProfileImage(localStorage.getItem('profileImage') || 'https://randomuser.me/api/portraits/men/32.jpg');
  }, []);

  // Derived values
  const unreadCount = notifications.filter(n => !n.read).length;
  // Dropdown open target and counts: admins should open admin pending-signups page
  const notificationsOpenTarget = role === 'admin' ? '/admin/pending-signups' : '/notifications';
  const notificationsItemsCount = role === 'admin' ? (pendingUsers.length + activeUsers.length) : notifications.length;

  // Load notifications once on mount so the bell shows unread count immediately after login
  useEffect(() => {
    fetchNotifications();
    // optional: poll every 60s for new notifications while on dashboard (uncomment if desired)
    // const id = setInterval(fetchNotifications, 60000);
    // return () => clearInterval(id);
  }, [role]); // Add role as dependency since notifications may depend on user role

  // Load recent leads for the New Leads card
  const [recentLeads, setRecentLeads] = useState([]);
  useEffect(() => {
    let mounted = true;
    async function loadRecentLeads() {
      try {
        const data = await fetchRecentLeads();
        if (!mounted) return;
        const arr = Array.isArray(data) ? data : (data.rows || data.processed || []);
        setRecentLeads(arr);
        setKpiData(prev => ({ ...prev, leads: arr.length || prev.leads }));
      } catch (err) {
        console.error('Failed to load recent leads for dashboard:', err);
      }
    }
    loadRecentLeads();
    return () => { mounted = false; };
  }, []);

  // Load active companies count for the Active Companies KPI card
  useEffect(() => {
    let mounted = true;
    const loadCompaniesCount = async () => {
      try {
        const res = await axios.get('/api/companies');
        const data = Array.isArray(res.data) ? res.data : (res.data.rows || []);
        if (!mounted) return;
        setKpiData(prev => ({ ...prev, companies: (data && data.length) || prev.companies }));
      } catch (err) {
        console.error('Failed to load companies count for dashboard:', err);
      }
    };
    loadCompaniesCount();
    return () => { mounted = false; };
  }, []);

  // Load pending reminders count for the Pending Tasks card
  useEffect(() => {
    let mounted = true;
    const loadPendingRemindersCount = async () => {
      try {
        const res = await axios.get('/api/reminders');
        const data = Array.isArray(res.data) ? res.data : (res.data.rows || []);
        if (!mounted) return;
        const pendingCount = data.filter(r => !r.done).length;
        setMetrics(prev => ({ ...prev, tasks: pendingCount }));
      } catch (err) {
        console.error('Failed to load pending reminders for dashboard:', err);
      }
    };
    loadPendingRemindersCount();
    return () => { mounted = false; };
  }, []);

  // Load compliance score for the Conversion/Compliance Rate card
  useEffect(() => {
    let mounted = true;
    const loadComplianceScore = async () => {
      try {
        const res = await axios.get('/api/compliances');
        const docs = Array.isArray(res.data) ? res.data : (res.data.rows || []);
        if (!mounted) return;
        const total = docs.length || 0;
        const approved = total > 0 ? docs.filter(d => (d.status || '').toLowerCase() === 'approved').length : 0;
        const score = total > 0 ? Math.round((approved / total) * 100) : 0;
        setKpiData(prev => ({ ...prev, conversion: score }));
      } catch (err) {
        console.error('Failed to load compliance score for dashboard:', err);
      }
    };
    loadComplianceScore();
    // Refresh compliance score when other parts of the app report updates
    const handler = () => {
      loadComplianceScore();
    };
    window.addEventListener('compliances:updated', handler);
    // Poll as a fallback to ensure near-real-time updates (every 15s)
    const poll = setInterval(() => {
      loadComplianceScore();
    }, 15000);
    return () => { 
      mounted = false; 
      window.removeEventListener('compliances:updated', handler);
      clearInterval(poll);
    };
  }, []);

  // Load ESG score (average) from reports module for the ESG Score card
  useEffect(() => {
    let mounted = true;
    const loadEsgScore = async () => {
      try {
        const res = await axios.get('/api/reports');
        const reports = Array.isArray(res.data) ? res.data : (res.data.rows || []);
        if (!mounted) return;
        // Try common fields: esg_score, esg, score
        const scores = reports.map(r => {
          const v = r.esg_score ?? r.esg ?? r.score ?? r.esgScore ?? null;
          if (v === null || v === undefined) return NaN;
          const n = typeof v === 'number' ? v : Number(v);
          return isNaN(n) ? NaN : n;
        }).filter(n => !isNaN(n));
        const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 92;
        setMetrics(prev => ({ ...prev, esg: avg }));
      } catch (err) {
        console.error('Failed to load ESG score for dashboard:', err);
      }
    };
    loadEsgScore();
    return () => { mounted = false; };
  }, []);

  // Load contacts count for the Contacts card
  useEffect(() => {
    let mounted = true;
    const loadContactsCount = async () => {
      try {
        const res = await axios.get('/api/contacts');
        const data = Array.isArray(res.data) ? res.data : (res.data.rows || []);
        if (!mounted) return;
        setMetrics(prev => ({ ...prev, contacts: (data && data.length) || 0 }));
      } catch (err) {
        console.error('Failed to load contacts count for dashboard:', err);
      }
    };
    loadContactsCount();
    return () => { mounted = false; };
  }, []);

  // Load leads grouped by source for the 'Leads by Source' chart
  useEffect(() => {
    let mounted = true;
    const loadLeadsBySource = async () => {
      try {
        const res = await axios.get('/api/leads');
        const leads = Array.isArray(res.data) ? res.data : (res.data.rows || []);
        if (!mounted) return;

        if (leads.length === 0) {
          // Keep dummy data if no leads found
          return;
        }

        // Normalize source field from common possible keys
        const getSource = (l) => l.source || l.origin || l.lead_source || l.source_type || (l.metadata && l.metadata.source) || 'Unknown';

        const counts = {};
        leads.forEach(l => {
          const s = String(getSource(l) || 'Unknown');
          counts[s] = (counts[s] || 0) + 1;
        });

        // Convert to sorted arrays (desc)
        const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
        const labels = entries.map(e => e[0]);
        const data = entries.map(e => e[1]);

        // Color palette (repeats if more sources than colors)
        const palette = ['#00ADB5', '#FF5722', '#A78BFA', '#22d3ee', '#F59E42', '#FF4081', '#4ADE80'];
        const backgroundColor = labels.map((_, i) => palette[i % palette.length]);

        setEventsChartData({
          labels,
          datasets: [
            {
              label: 'Leads',
              data,
              backgroundColor,
              borderColor: backgroundColor,
              borderWidth: 1,
              tension: 0.3,
            }
          ]
        });
      } catch (err) {
        console.error('Failed to load leads by source for dashboard:', err);
      }
    };
    loadLeadsBySource();
    return () => { mounted = false; };
  }, []);

  // Load recent activities (demo data + listen for updates from Activity Tracker)
  useEffect(() => {
    // Initialize with demo activities
    const demoActivities = [
      {
        id: 1,
        action: 'Logged in to dashboard',
        user: username,
        timestamp: new Date().toISOString(),
        type: 'login'
      },
      {
        id: 2,
        action: 'Viewed compliance documents',
        user: username,
        timestamp: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
        type: 'view'
      }
    ];
    
    setRecentActivities(demoActivities);

    // Listen for new activities from Activity Tracker
    const handleActivityAdded = (event) => {
      const newActivity = event.detail;
      setRecentActivities(prev => [newActivity, ...prev].slice(0, 10));
    };

    window.addEventListener('activity:added', handleActivityAdded);
    
    return () => {
      window.removeEventListener('activity:added', handleActivityAdded);
    };
  }, [username]);

  // Find the active module component
  const activeModule = sidebarLinks.find((item) => item.to === `/${activeTab}`)?.component || null;

  // Prepare a fallback sales dataset so the Revenue Trend chart shows the Total Revenue as a base
  const fallbackSalesData = {
    labels: ['Now'],
    datasets: [
      {
        label: 'Total Revenue',
        data: [kpiData.revenue || 0],
        borderColor: '#00ADB5',
        backgroundColor: 'rgba(0,173,181,0.15)',
        fill: true,
        tension: 0.3,
      }
    ]
  };

  const hasSalesData = salesChartData && Array.isArray(salesChartData.labels) && salesChartData.labels.length > 0 && Array.isArray(salesChartData.datasets) && salesChartData.datasets.length > 0;

  // Download dashboard as image
  const downloadSummary = async () => {
    try {
      // Load html2canvas if not available
      if (!window.html2canvas) {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
        document.head.appendChild(script);
        await new Promise((resolve) => { script.onload = resolve; });
      }
      
      const element = document.getElementById('dashboard-content');
      const canvas = await window.html2canvas(element, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#1A1A2E'
      });
      
      canvas.toBlob((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const date = new Date().toISOString().slice(0,10);
        a.download = `crm-dashboard-${date}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      });
    } catch (err) {
      console.error('Screenshot failed:', err);
      alert('Failed to capture dashboard. Please try again.');
    }
  };


  // Global search: call backend (debounced)
  useEffect(() => {
    if (!search || search.length < 2) {
      setGlobalResults({});
      return;
    }

    setLoadingSearch(true);
    searchTimeout.current = setTimeout(async () => {
      try {
        const res = await axios.get(`/api/global-search?q=${encodeURIComponent(search)}`);
        const grouped = {};
        (res.data.results || []).forEach(item => {
          if (!grouped[item.type]) grouped[item.type] = [];
          grouped[item.type].push(item);
        });
        setGlobalResults(grouped);
      } catch (err) {
        setGlobalResults({});
      } finally {
        setLoadingSearch(false);
      }
    }, 350);

    return () => clearTimeout(searchTimeout.current);
  }, [search]);

  // Approve / Reject helpers used by dashboard panel and bell dropdown
  const approvePending = async (id) => {
    try {
      await axios.post('/api/approve-user', { id });
      setPendingUsers(prev => prev.filter(p => p.id !== id));
    } catch (e) {
      console.error('Approve failed', e);
      // optionally show an error toast
    }
  };

  const rejectPending = async (id) => {
    try {
      await axios.post('/api/reject-user', { id });
    } catch (e) {
      console.error('Reject failed', e);
    }
  };

  // Delete pending signup request (admin) from bell dropdown
  const deletePending = async (id) => {
    try {
      await axios.post('/api/pending-users/delete', { id });
      setPendingUsers(prev => prev.filter(p => p.id !== id));
    } catch (e) {
      console.error('Delete pending failed', e);
    }
  };

  // Remove an active user (admin) from the bell dropdown
  const deleteActiveUser = async (id) => {
    if (!window.confirm('Remove this user and revoke their credentials?')) return;
    setDeletingUserId(id);
    try {
      // Ensure we send a numeric id when possible
      const payload = { id: typeof id === 'number' ? id : Number(id) };
      // Prefer RESTful DELETE endpoint
      const url = `${API_BASE}/api/users/${payload.id}`;
      console.log('Attempting to delete user', payload, 'DELETE', url);
      let res;
      try {
        res = await axios.delete(url);
      } catch (e) {
        // If DELETE returns 404, fallback to POST-style endpoint
        if (e && e.response && e.response.status === 404) {
          console.warn('DELETE endpoint returned 404, falling back to POST /api/users/delete');
          try {
            res = await axios.post(`${API_BASE}/api/users/delete`, payload);
          } catch (e2) {
            // try relative fallback
            res = await axios.post('/api/users/delete', payload);
          }
        } else {
          throw e;
        }
      }

      if (res && ((res.data && res.data.ok === true) || (res.status >= 200 && res.status < 300))) {
        setActiveUsers(prev => prev.filter(u => u.id !== id));
      } else {
        const msg = (res && res.data && (res.data.error || res.data.message)) || 'Unknown server response';
        console.error('Unexpected delete response', res);
        window.alert('Failed to remove user: ' + msg);
      }
    } catch (e) {
      // Show detailed error to help debugging (network / CORS / 404 etc.)
      console.error('Delete active user failed', e);
      const serverMsg = e && e.response && (e.response.data && (e.response.data.error || e.response.data.message))
        ? (e.response.data.error || e.response.data.message)
        : (e.message || String(e));
      window.alert('Failed to remove user: ' + serverMsg + '\n(See console Network tab for full request/response)');
    } finally {
      setDeletingUserId(null);
    }
  };

  // Notification helpers
  const fetchNotifications = async () => {
    try {
      const res = await axios.get('/api/notifications');
      setNotifications(Array.isArray(res.data) ? res.data : (res.data.notifications || []));
    } catch (e) {
      console.error('Failed to fetch notifications', e);
      setNotifications([]);
    }
  };

  const markNotificationRead = async (id) => {
    try {
      // backend expects PUT to update the notification resource (same as Notifications page)
      await axios.put(`/api/notifications/${id}`, { read: true });
      // update local state optimistically and refresh list to stay in sync
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
      fetchNotifications();
    } catch (e) {
      console.error('Mark read failed', e);
    }
  };

  const deleteNotification = async (id) => {
    try {
      // Use RESTful delete endpoint on the server
      await axios.delete(`/api/notifications/${id}`);
      setNotifications(prev => prev.filter(n => n.id !== id));
    } catch (e) {
      console.error('Delete notification failed', e);
    }
  };

  // Simple form state for non-admins to send a message / feedback
  const [notifyText, setNotifyText] = useState('');
  const sendNotification = async (e) => {
    e && e.preventDefault && e.preventDefault();
    if (!notifyText || notifyText.trim().length === 0) return;
    try {
      await axios.post('/api/notifications/send', { message: notifyText.trim() });
      setNotifyText('');
      // refresh list after send
      fetchNotifications();
    } catch (err) {
      console.error('Send notification failed', err);
    }
  };

  // Typing effect for welcome text
  useEffect(() => {
    const welcomeText = `Welcome back, ${username}!`;
    setTypedText('');
    let i = 0;
    const interval = setInterval(() => {
      setTypedText((prev) => prev + (welcomeText[i] || ''));
      i++;
      if (i === welcomeText.length) clearInterval(interval);
    }, 100);
    return () => clearInterval(interval);
  }, [username]);

  // Fetch reminders when the reminders dropdown opens
  useEffect(() => {
    const fetchReminders = async () => {
      try {
        const res = await axios.get('/api/reminders');
        setReminders(Array.isArray(res.data) ? res.data : (res.data.rows || []));
      } catch (error) {
        setReminders([]);
        console.error('Failed to fetch reminders:', error);
      }
    };

    if (showRemindersDropdown) {
      fetchReminders();
    }
  }, [showRemindersDropdown]);

  const markReminderDone = async (id) => {
    try {
      await axios.patch(`/api/reminders/${id}`, { done: true });
      setReminders(prev => prev.map(r => r.id === id ? { ...r, done: true } : r));
    } catch (e) {
      console.error('Mark reminder done failed', e);
    }
  };

  const deleteReminder = async (id) => {
    try {
      await axios.delete(`/api/reminders/${id}`);
      setReminders(prev => prev.filter(r => r.id !== id));
    } catch (e) {
      console.error('Delete reminder failed', e);
    }
  };

  // When the notifications dropdown opens, fetch notifications for everyone;
  // if admin, also fetch pending signups and active users.
  useEffect(() => {
    if (!showNotificationsDropdown) return;
    let cancelled = false;

    (async () => {
      try {
        // fetch notifications for display only. Do not load pending/active users here
        // so the bell icon dropdown remains focused on notifications for all users.
        await fetchNotifications();
      } catch (err) {
        // ignore top-level fetch errors
      }
    })();

    return () => { cancelled = true; };
  }, [showNotificationsDropdown]);

  return (
    <div id="dashboard-root" className="min-h-screen bg-gradient-to-br from-[#1A1A2E] via-[#16213E] to-[#0F3460] text-white font-sans flex flex-col">
      <header className="sticky top-0 z-40 px-8 py-4 bg-gradient-to-r from-[#16213E] to-[#0F3460] backdrop-blur-md shadow-lg" style={{ borderBottom: `1px solid ${themeColor}` }}>
        <div className="flex items-center justify-between w-full">
          {/* Left side - Logo and Search */}
          <div className="flex items-center gap-6">
            <Link to="/dashboard" className="flex items-center text-white">
              <img 
                src={localStorage.getItem('companyLogo') || '/assets/logo1.png'} 
                alt="Logo" 
                className="h-10 w-10 rounded-full bg-[#0f2233] p-1 border border-[#00ADB5]"
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = '/assets/logo1.png';
                }}
              />
              <span className="text-xl font-extrabold tracking-wide text-[#00ADB5] ml-2">CRM</span>
            </Link>
            <div className="relative max-w-lg">
              <input
                type="text"
                placeholder="Global Search..."
                className="w-full px-5 py-3 rounded-full bg-[#16213E]/80 text-base text-white placeholder-[#B8C1EC] focus:outline-none"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ border: `1px solid ${themeColor}`, boxShadow: 'none', fontFamily: 'Inter, Poppins, sans-serif' }}
              />
            </div>
          </div>

          {/* Right side - Notifications, Reminders, Settings, Profile */}
          <div className="flex items-center gap-6 ml-8">
            {/* Notifications */}
            <div className="relative">
              <button 
                onClick={() => {
                  setShowNotificationsDropdown(s => !s);
                  setShowRemindersDropdown(false);
                  setShowSettingsDropdown(false);
                }} 
                className="relative text-2xl text-[#00ADB5] hover:text-[#FF5722]"
              >
                <FiBell />
                {unreadCount > 0 ? (
                  <span className="absolute -top-2 -right-2 inline-flex items-center justify-center text-[10px] leading-none bg-red-500 text-white rounded-full px-1.5 py-0.5 border-2 border-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                ) : (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#6A5ACD] rounded-full border-2 border-white" />
                )}
              </button>
              {showNotificationsDropdown && (
                <div className="absolute right-0 mt-3 w-96 bg-[#16213E] border border-[#00ADB5] rounded-lg shadow-lg z-50 p-4">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <button onClick={() => setShowNotificationsDropdown(false)} className="text-xs bg-[#0f2a3a] border border-[#00ADB5] text-[#00ADB5] px-2 py-1 rounded">← Close</button>
                          <div className="text-sm font-bold text-[#00ADB5]">Notifications</div>
                        </div>
                        <div className="flex items-center gap-2">
                            <button 
                              onClick={() => { 
                                setShowNotificationsDropdown(false); 
                                navigate(notificationsOpenTarget); 
                              }} 
                              className="text-xs bg-[#00ADB5] text-white px-3 py-1 rounded hover:bg-[#0F3460] transition-colors"
                            >
                              {role === 'admin' ? 'Open admin →' : 'Open →'}
                            </button>
                            <div className="text-xs text-[#B8C1EC]">{notificationsItemsCount} items</div>
                          </div>
                      </div>                  <div className="max-h-[400px] overflow-y-auto space-y-2">
                    {notifications.length === 0 ? (
                      <div className="text-center text-[#B8C1EC] py-4">No notifications</div>
                    ) : (
                      notifications.map((notification) => (
                        <div 
                          key={notification.id} 
                          className={`p-3 rounded-lg border ${notification.read ? 'bg-[#0f2233] border-[#23305a] opacity-80' : 'bg-[#0b1830] border-[#1f3556]'}`}
                        >
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-white">{notification.title}</span>
                                {!notification.read && (
                                  <span className="px-1.5 py-0.5 text-[10px] bg-red-500 text-white rounded-full">New</span>
                                )}
                              </div>
                              <p className="text-sm text-[#B8C1EC] mt-1">{notification.message}</p>
                              <div className="flex items-center gap-2 mt-2 text-xs text-[#9AA6D6]">
                                <span>{new Date(notification.timestamp).toLocaleString()}</span>
                              </div>
                            </div>
                            <div className="flex flex-col gap-2 ml-3">
                              {notification.type === 'approval_request' && (
                                <button
                                  onClick={() => approvePending(notification.id)}
                                  className="text-xs bg-green-600 text-white px-2 py-1 rounded hover:bg-green-700"
                                >
                                  Approve
                                </button>
                              )}
                              {!notification.read && (
                                <button
                                  onClick={() => markNotificationRead(notification.id)}
                                  className="text-xs bg-[#0f2a3a] border border-[#00ADB5] text-[#00ADB5] px-2 py-1 rounded hover:bg-[#0a1f2d]"
                                >
                                  Mark Read
                                </button>
                              )}
                              <button
                                onClick={() => deleteNotification(notification.id)}
                                className="text-xs text-red-400 hover:text-red-300"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Form for non-admin users to send notifications */}
                  {role !== 'admin' && (
                    <div className="mt-4 pt-4 border-t border-[#23305a]">
                      <form onSubmit={sendNotification} className="flex gap-2">
                        <input
                          type="text"
                          value={notifyText}
                          onChange={(e) => setNotifyText(e.target.value)}
                          placeholder="Send a message..."
                          className="flex-1 px-3 py-2 bg-[#0f2233] border border-[#23305a] rounded text-white text-sm"
                        />
                        <button
                          type="submit"
                          disabled={!notifyText.trim()}
                          className="px-3 py-2 bg-gradient-to-r from-[#00ADB5] to-[#FF5722] text-white rounded text-sm disabled:opacity-50"
                        >
                          Send
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Messages/Reminders */}
            <div className="relative">
              <button 
                onClick={() => {
                  setShowRemindersDropdown(s => !s);
                  setShowNotificationsDropdown(false);
                  setShowSettingsDropdown(false);
                }}
                className="relative text-2xl text-[#00ADB5] hover:text-[#FF5722]"
              >
                <FiMessageCircle />
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#6A5ACD] rounded-full border-2 border-white" />
              </button>
              {showRemindersDropdown && (
                <div className="absolute right-0 mt-3 w-96 bg-[#16213E] border border-[#00ADB5] rounded-lg shadow-lg z-50 p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <button onClick={() => setShowRemindersDropdown(false)} className="text-xs bg-[#0f2a3a] border border-[#00ADB5] text-[#00ADB5] px-2 py-1 rounded">← Close</button>
                      <div className="text-sm font-bold text-[#00ADB5]">Reminders</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button 
                        onClick={() => { 
                          setShowRemindersDropdown(false); 
                          navigate('/reminders'); 
                        }} 
                        className="text-xs bg-[#00ADB5] text-white px-3 py-1 rounded hover:bg-[#0F3460] transition-colors"
                      >
                        Open →
                      </button>
                      <div className="text-xs text-[#B8C1EC]">{reminders.length} items</div>
                    </div>
                  </div>
                  <div className="max-h-[400px] overflow-y-auto space-y-2">
                    {reminders.length === 0 ? (
                      <div className="text-center text-[#B8C1EC] py-4">No reminders</div>
                    ) : (
                      reminders.map((reminder) => (
                        <div 
                          key={reminder.id} 
                          className={`p-3 rounded-lg border ${reminder.done ? 'bg-[#0f2233] border-[#23305a] opacity-80' : 'bg-[#0b1830] border-[#1f3556]'}`}
                        >
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-white">{reminder.title}</span>
                                {!reminder.done && (
                                  <span className="px-1.5 py-0.5 text-[10px] bg-yellow-500 text-white rounded-full">Pending</span>
                                )}
                              </div>
                              <p className="text-sm text-[#B8C1EC] mt-1">{reminder.message}</p>
                              <div className="flex items-center gap-2 mt-2 text-xs text-[#9AA6D6]">
                                <span>{new Date(reminder.timestamp).toLocaleString()}</span>
                              </div>
                            </div>
                            <div className="flex flex-col gap-2 ml-3">
                              {!reminder.done && (
                                <button
                                  onClick={() => markReminderDone(reminder.id)}
                                  className="text-xs bg-[#0f2a3a] border border-[#00ADB5] text-[#00ADB5] px-2 py-1 rounded hover:bg-[#0a1f2d]"
                                >
                                  Mark Done
                                </button>
                              )}
                              <button
                                onClick={() => deleteReminder(reminder.id)}
                                className="text-xs text-red-400 hover:text-red-300"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Settings */}
            <div className="relative">
              <button 
                onClick={() => {
                  setShowSettingsDropdown(s => !s);
                  setShowRemindersDropdown(false);
                  setShowNotificationsDropdown(false);
                }}
                className="relative text-2xl text-[#00ADB5] hover:text-[#FF5722]"
              >
                <FiSettings />
              </button>
              {showSettingsDropdown && (
                <div className="absolute right-0 mt-3 w-96 bg-[#16213E] border border-[#00ADB5] rounded-lg shadow-lg z-50 p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <button onClick={() => setShowSettingsDropdown(false)} className="text-xs bg-[#0f2a3a] border border-[#00ADB5] text-[#00ADB5] px-2 py-1 rounded">← Close</button>
                      <div className="text-sm font-bold text-[#00ADB5]">Settings</div>
                    </div>
                    <div className="text-xs text-[#B8C1EC]">v1.0</div>
                  </div>
                  <div className="space-y-4">
                    {/* Logo Section */}
                    <div className="border-b border-[#23305a] pb-4">
                      <div className="flex items-center justify-between mb-3">
                        <div className="text-sm font-bold text-white">Company Logo</div>
                        <div className="relative group">
                          <img 
                            src="/assets/logo1.png"
                            alt="Logo" 
                            className="h-16 w-16 rounded border-2 border-[#00ADB5] group-hover:opacity-80 transition-opacity object-contain bg-[#0f2233] p-2" 
                          />
                          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <label htmlFor="logo-upload" className="cursor-pointer bg-black/50 rounded p-2 hover:bg-black/70">
                              <FiUploadCloud className="text-white text-lg" />
                            </label>
                            <input 
                              type="file" 
                              id="logo-upload" 
                              accept="image/*" 
                              className="hidden" 
                              onChange={(e) => {
                                const file = e.target.files[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = () => {
                                    // Save logo to localStorage
                                    localStorage.setItem('companyLogo', reader.result);
                                    // You might want to add a state for the logo
                                    window.location.reload(); // Refresh to show new logo
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                            />
                          </div>
                        </div>
                      </div>
                      <p className="text-xs text-[#B8C1EC] mb-4">Upload your company logo (Recommended size: 128x128px)</p>
                    </div>

                    {/* Profile Section */}
                    <div className="border-b border-[#23305a] pb-4">
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <div className="text-sm font-bold text-white mb-1">Profile Picture</div>
                          <div className="text-xs text-[#B8C1EC]">{role}</div>
                        </div>
                        <div className="relative group">
                          <img 
                            src={profileImage} 
                            alt="Profile" 
                            className="h-16 w-16 rounded-full border-2 border-[#00ADB5] group-hover:opacity-80 transition-opacity object-cover" 
                          />
                          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <label htmlFor="profile-upload" className="cursor-pointer bg-black/50 rounded-full p-2 hover:bg-black/70">
                              <FiCamera className="text-white text-lg" />
                            </label>
                            <input 
                              type="file" 
                              id="profile-upload" 
                              accept="image/*" 
                              className="hidden" 
                              onChange={(e) => {
                                const file = e.target.files[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = async () => {
                                    const imageData = reader.result;
                                    setProfileImage(imageData);
                                    localStorage.setItem('profileImage', imageData);
                                    
                                    // Save to database
                                    try {
                                      const userId = localStorage.getItem('userId') || localStorage.getItem('username');
                                      await axios.put('/api/users/profile-image', {
                                        userId,
                                        profileImage: imageData
                                      });
                                    } catch (err) {
                                      console.error('Failed to save profile image to database:', err);
                                    }
                                    
                                    // Notify sidebar to update profile picture
                                    window.dispatchEvent(new Event('profileImageUpdated'));
                                  };
                                  reader.readAsDataURL(file);
                                }
                              }}
                            />
                          </div>
                        </div>
                      </div>
                      <div className="space-y-3">
                        <div>
                          <label className="text-xs text-[#B8C1EC] block mb-1">Display name</label>
                          <input
                            type="text"
                            value={usernameState}
                            onChange={(e) => setUsernameState(e.target.value)}
                            className="w-full px-3 py-2 rounded bg-[#0f2233] border border-[#23305a] text-white"
                          />
                        </div>
                        <div>
                          <label className="text-xs text-[#B8C1EC] block mb-1">Email</label>
                          <input
                            type="email"
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              localStorage.setItem('email', e.target.value);
                            }}
                            placeholder="Enter your email"
                            className="w-full px-3 py-2 rounded bg-[#0f2233] border border-[#23305a] text-white"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Theme Section */}
                    <div className="border-b border-[#23305a] pb-4">
                      <div className="flex items-center gap-2 mb-3">
                        <FiSliders className="text-[#00ADB5]" />
                        <span className="text-sm font-bold text-white">Theme Settings</span>
                      </div>
                      <div>
                        <label className="text-xs text-[#B8C1EC] block mb-1">Theme color</label>
                        <div className="flex items-center gap-2">
                          <input 
                            type="color" 
                            value={themeColor} 
                            onChange={(e) => setThemeColor(e.target.value)} 
                            className="w-10 h-8 p-0 border-0 bg-transparent cursor-pointer" 
                          />
                          <input 
                            type="text" 
                            value={themeColor} 
                            onChange={(e) => setThemeColor(e.target.value)} 
                            className="w-full px-3 py-2 rounded bg-[#0f2233] border border-[#23305a] text-white"
                          />
                        </div>
                      </div>
                      <div className="mt-2">
                        <label className="text-xs text-[#B8C1EC] block mb-1">Preset colors</label>
                        <div className="flex gap-2 mt-1">
                          {['#00ADB5', '#FF5722', '#6A5ACD', '#4CAF50', '#E91E63'].map(color => (
                            <button
                              key={color}
                              onClick={() => setThemeColor(color)}
                              className="w-8 h-8 rounded-full border-2 border-white/20 hover:border-white/50 transition-colors"
                              style={{ backgroundColor: color }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center justify-end gap-2">
                      <button 
                        onClick={() => {
                          const oldTheme = localStorage.getItem('themeColor') || '#00ADB5';
                          setUsernameState(localStorage.getItem('username') || (role === 'admin' ? 'Admin' : 'User'));
                          setThemeColor(oldTheme);
                          setEmail(localStorage.getItem('email') || '');
                          setProfileImage(localStorage.getItem('profileImage') || 'https://randomuser.me/api/portraits/men/32.jpg');
                        }} 
                        className="text-xs bg-[#0f2a3a] border border-[#00ADB5] text-[#00ADB5] px-3 py-1 rounded hover:bg-[#0a1f2d] transition-colors"
                      >
                        Reset
                      </button>
                      <button 
                        onClick={() => {
                          localStorage.setItem('username', usernameState);
                          localStorage.setItem('themeColor', themeColor);
                          localStorage.setItem('email', email);
                          setShowSettingsDropdown(false);
                          setShowSettingsSaved(true);
                          setTimeout(() => setShowSettingsSaved(false), 2500);
                        }} 
                        className="text-xs bg-gradient-to-r from-[#00ADB5] to-[#FF5722] text-white px-3 py-1 rounded"
                      >
                        Save Changes
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Profile Picture */}
            <img 
              src={profileImage} 
              alt="avatar" 
              className="h-10 w-10 rounded-full border-2 object-cover" 
              style={{ borderColor: themeColor }} 
            />
          </div>
        </div>
      </header>

      {/* Settings saved toast */}
      {showSettingsSaved && (
        <div className="fixed right-6 top-20 z-50 bg-[#16213E] text-white px-4 py-2 rounded shadow-lg" style={{ border: `1px solid ${themeColor}` }}>
          <div className="text-sm font-semibold">Settings saved</div>
          <div className="text-xs text-[#B8C1EC]">Your changes have been saved successfully</div>
        </div>
      )}

      {/* Main Content removed (duplicate header/navigation block) */}
      
      {showSettingsSaved && (
        <div className="fixed right-6 top-20 z-50 bg-[#16213E] text-white px-4 py-2 rounded shadow-lg" style={{ border: `1px solid ${themeColor}` }}>
          <div className="text-sm font-semibold">Settings saved</div>
          <div className="text-xs text-[#B8C1EC]">Display name and theme color updated</div>
        </div>
      )}
      
      {/* Main Content Grid */}
      <main className="flex-1">
        <div id="dashboard-content" className="p-8">
          {activeTab === "dashboard" ? (
            <>
              {/* Top Row: KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                {/* KPI Card 1 */}
                <div className="bg-gradient-to-br from-[#16213E] to-[#0F3460] rounded-2xl shadow-xl p-6 flex flex-col gap-2 min-h-[140px] border border-[#00ADB5] text-white">
                  <div className="flex items-center gap-2 mb-2">
                    <FiDollarSign className="text-2xl text-[#00ADB5]" />
                    <span className="text-xs font-semibold text-[#00ADB5]">Total Revenue</span>
                  </div>
                  <span className="text-3xl font-extrabold text-white">${kpiData.revenue}</span>
                  <span className="text-xs text-[#B8C1EC]">This year</span>
                </div>
                {/* KPI Card 2 */}
                <div className="bg-gradient-to-br from-[#16213E] to-[#0F3460] rounded-2xl shadow-xl p-6 flex flex-col gap-2 min-h-[140px] border border-[#00ADB5] text-white">
                  <div className="flex items-center gap-2 mb-2">
                    <FiUsers className="text-2xl text-[#00ADB5]" />
                    <span className="text-xs font-semibold text-[#00ADB5]">New Leads</span>
                  </div>
                  <span className="text-3xl font-extrabold text-white">{kpiData.leads}</span>
                  <div className="text-xs text-[#B8C1EC]">This month</div>
                  {/* Recent leads preview */}
                  <ul className="mt-3 text-sm text-[#B8C1EC] space-y-1">
                    {recentLeads && recentLeads.length > 0 ? (
                      recentLeads.slice(0,3).map((l, i) => (
                        <li key={l.id || i} className="truncate">
                          <span className="font-semibold text-white">{l.name || l.company || l.originalname || 'Lead'}</span>
                          <span className="ml-2 text-xs text-gray-400">{l.timestamp ? new Date(l.timestamp).toLocaleDateString() : ''}</span>
                        </li>
                      ))
                    ) : (
                      <li className="text-xs text-gray-400">No recent leads</li>
                    )}
                  </ul>
                  <div className="mt-3">
                    <Link to="/pipeline" className="text-xs text-cyan-300 hover:underline">View all leads →</Link>
                  </div>
                </div>
                {/* KPI Card 3 */}
                <div className="bg-gradient-to-br from-[#16213E] to-[#0F3460] rounded-2xl shadow-xl p-6 flex flex-col gap-2 min-h-[140px] border border-[#00ADB5] text-white">
                  <div className="flex items-center gap-2 mb-2">
                    <FiTrendingUp className="text-2xl text-[#00ADB5]" />
                    <span className="text-xs font-semibold text-[#00ADB5]">Conversion Rate</span>
                  </div>
                  <span className="text-3xl font-extrabold text-white">{kpiData.conversion}%</span>
                  <span className="text-xs text-[#B8C1EC]">This quarter</span>
                </div>
                {/* KPI Card 4 */}
                <div className="bg-gradient-to-br from-[#16213E] to-[#0F3460] rounded-2xl shadow-xl p-6 flex flex-col gap-2 min-h-[140px] border border-[#00ADB5] text-white">
                  <div className="flex items-center gap-2 mb-2">
                    <FiPieChart className="text-2xl text-[#00ADB5]" />
                    <span className="text-xs font-semibold text-[#00ADB5]">Active Companies</span>
                  </div>
                  <span className="text-3xl font-extrabold text-white">{kpiData.companies}</span>
                  <span className="text-xs text-[#B8C1EC]">Now</span>
                </div>
              </div>
              {/* Second Row: Metric Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <div className="bg-gradient-to-br from-[#16213E] to-[#0F3460] rounded-2xl shadow p-5 flex flex-col gap-2 min-h-[120px] border border-[#00ADB5] text-white">
                  <span className="text-base font-semibold text-white">ESG Score</span>
                  <span className="text-2xl font-bold text-[#00ADB5]">{metrics.esg}</span>
                  <button className="mt-auto bg-gradient-to-r from-[#00ADB5] to-[#FF5722] text-white rounded-lg px-3 py-1 text-xs font-semibold">View</button>
                </div>
                <div className="bg-[#16213E] rounded-2xl shadow p-5 flex flex-col gap-2 min-h-[120px] border border-[#00ADB5] text-white">
                  <span className="text-base font-semibold text-white">Pending Tasks</span>
                  <span className="text-2xl font-bold text-[#00ADB5]">{metrics.tasks}</span>
                  <button className="mt-auto bg-gradient-to-r from-[#00ADB5] to-[#FF5722] text-white rounded-lg px-3 py-1 text-xs font-semibold">View</button>
                </div>
                <div className="bg-[#16213E] rounded-2xl shadow p-5 flex flex-col gap-2 min-h-[120px] border border-[#00ADB5] text-white">
                  <span className="text-base font-semibold text-white">Compliance Rate</span>
                  <span className="text-2xl font-bold text-[#00ADB5]">{metrics.compliance}%</span>
                  <button className="mt-auto bg-gradient-to-r from-[#00ADB5] to-[#FF5722] text-white rounded-lg px-3 py-1 text-xs font-semibold">View</button>
                </div>
                <div className="bg-[#16213E] rounded-2xl shadow p-5 flex flex-col gap-2 min-h-[120px] border border-[#00ADB5] text-white">
                  <span className="text-base font-semibold text-white">Contacts</span>
                  <span className="text-2xl font-bold text-[#00ADB5]">{metrics.contacts}</span>
                  <button onClick={() => navigate('/contacts')} className="mt-auto bg-gradient-to-r from-[#00ADB5] to-[#FF5722] text-white rounded-lg px-3 py-1 text-xs font-semibold">View</button>
                </div>
              </div>
              {/* Third Row: Data Visualization Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
                {/* Bar Chart 1 */}
                <div className="bg-[#16213E] rounded-2xl shadow p-6 border border-[#00ADB5]">
                  <span className="text-base font-semibold text-white mb-2 block">Leads by Source</span>
                  {eventsChartData && eventsChartData.labels && eventsChartData.labels.length > 0 && eventsChartData.datasets && eventsChartData.datasets.length > 0 ? (
                    <Bar data={eventsChartData} options={eventsChartOptions} height={120} />
                  ) : (
                    <div className="text-[#B8C1EC] text-sm py-8 text-center">No event data available</div>
                  )}
                </div>
                {/* Bar Chart 2 */}
                <div className="bg-[#16213E] rounded-2xl shadow p-6 border border-[#00ADB5]">
                  <span className="text-base font-semibold text-white mb-2 block">Revenue Trend</span>
                  {salesChartData && salesChartData.labels && salesChartData.labels.length > 0 && salesChartData.datasets && salesChartData.datasets.length > 0 ? (
                    <Line data={salesChartData} options={salesChartOptions} height={120} />
                  ) : (
                    <div className="text-[#B8C1EC] text-sm py-8 text-center">No sales data available</div>
                  )}
                </div>
                {/* Area Chart */}
                <div className="bg-[#16213E] rounded-2xl shadow p-6 border border-[#00ADB5]">
                  <span className="text-base font-semibold text-white mb-2 block">Engagement</span>
                  {salesChartData && salesChartData.labels && salesChartData.labels.length > 0 && salesChartData.datasets && salesChartData.datasets.length > 0 ? (
                    <Line data={salesChartData} options={{ ...salesChartOptions, elements: { line: { fill: true, backgroundColor: 'rgba(106,90,205,0.15)' } } }} height={120} />
                  ) : (
                    <div className="text-[#B8C1EC] text-sm py-8 text-center">No engagement data available</div>
                  )}
                </div>
              </div>
              {/* Bottom Row: Mixed Content Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Large Dollar Card */}
                <div className="bg-[#16213E] rounded-2xl shadow p-8 flex flex-col items-center justify-center min-h-[120px] border border-[#00ADB5]">
                  <span className="text-4xl font-extrabold text-[#00ADB5]">${kpiData.outstandingPayments || 0}</span>
                  <span className="text-xs text-[#B8C1EC] mt-2">Outstanding Payments</span>
                </div>
                {/* Recent Activity Feed */}
                <div className="bg-[#16213E] rounded-2xl shadow p-6 min-h-[120px] border border-[#00ADB5]">
                  <span className="text-base font-semibold text-white mb-2 block">Recent Activity</span>
                  <ul className="space-y-2 mt-2">
                    {recentActivities.length === 0 ? (
                      <li className="text-xs text-[#B8C1EC]">No recent activities.</li>
                    ) : (
                      recentActivities.map((activity, i) => (
                        <li key={activity.id || i} className="flex items-center gap-2">
                          <div className="h-7 w-7 rounded-full bg-[#00ADB5] flex items-center justify-center text-xs font-bold text-white">
                            {activity.user ? activity.user.charAt(0).toUpperCase() : 'U'}
                          </div>
                          <div className="flex-1">
                            <span className="font-semibold text-white text-sm">{activity.action}</span>
                            <div className="text-xs text-[#B8C1EC]">{activity.user} • {new Date(activity.timestamp).toLocaleString()}</div>
                          </div>
                        </li>
                      ))
                    )}
                  </ul>
                  <div className="mt-3">
                    <Link to="/activity" className="text-xs text-cyan-300 hover:underline">View all activities →</Link>
                  </div>
                </div>
                {/* Text-based Report Card */}
                <div className="bg-[#16213E] rounded-2xl shadow p-6 min-h-[120px] flex flex-col border border-[#00ADB5]">
                  <span className="text-base font-semibold text-white mb-2 block">Summary Report</span>
                  <p className="text-sm text-[#B8C1EC] flex-1">{kpiData.summaryReport || "Your CRM is performing above industry average. Conversion rates are up this quarter. Keep up the great work!"}</p>
                  <button
                    type="button"
                    onClick={downloadSummary}
                    className="mt-4 bg-gradient-to-r from-[#00ADB5] to-[#FF5722] text-white rounded-lg px-4 py-2 text-xs font-semibold self-end"
                  >
                    📸 Download Dashboard
                  </button>
                </div>
              </div>
            </>
          ) : (
            activeModule && React.createElement(activeModule, { search })
          )}
        </div>
      </main>
    </div>
  );
}

export default Dashboard;
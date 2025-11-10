
  import React, { useState, useEffect } from "react";
  import axios from "axios";
  import { useNavigate } from "react-router-dom";
  import SearchBar from '../components/SearchBar';
  import BackButton from '../components/BackButton';
  const role = localStorage.getItem('role');

export default function ActivityTracker() {
  const navigate = useNavigate();
  const [activities, setActivities] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [newActivity, setNewActivity] = useState({
    type: "Meeting",
    title: "",
    notes: "",
    outcome: "",
  });
  const [addingActivity, setAddingActivity] = useState(false);
  const [serverOffline, setServerOffline] = useState(false);

  const genTempId = () => `temp-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
  const [newReminder, setNewReminder] = useState({ task: "", due: "" });
  const [search, setSearch] = useState("");

  // Fetch activities and reminders from backend
  useEffect(() => {
    fetchActivities();
    fetchReminders();
    // load pending activities saved locally while server was down
    try {
      const pending = JSON.parse(localStorage.getItem('pendingActivities') || '[]');
      if (Array.isArray(pending) && pending.length) {
        // merge and dedupe pending with existing activities to avoid duplicate keys
        setActivities(prev => {
          const combined = [...pending, ...prev];
          const seen = new Set();
          const deduped = [];
          for (const item of combined) {
            const key = item.id || `${item.title}::${item.timestamp}`;
            if (!seen.has(key)) {
              seen.add(key);
              deduped.push(item);
            }
          }
          return deduped;
        });
        setServerOffline(true);
      }
    } catch (e) {
      console.error('Failed to load pending activities', e);
    }
  }, []);

  const fetchActivities = async () => {
    try {
      const res = await axios.get("/api/activities");
      setActivities(res.data);
    } catch (err) {
      // Keep existing activities (don't clear optimistic/local entries) and log the error
      console.error("Failed to fetch activities (server):", err?.response?.data || err.message || err);
    }
  };

  const fetchReminders = async () => {
    try {
      const res = await axios.get("/api/reminders");
      setReminders(res.data);
    } catch (err) {
      // Keep existing reminders and log the error
      console.error("Failed to fetch reminders (server):", err?.response?.data || err.message || err);
    }
  };

  // Add activity
  const handleAddActivity = async () => {
    if (!newActivity.title || !newActivity.notes) return;
    setAddingActivity(true);
    
    // Create activity object for demo mode
    const activityData = {
      id: `activity-${Date.now()}`,
      type: newActivity.type,
      title: newActivity.title,
      notes: newActivity.notes,
      outcome: newActivity.outcome,
      timestamp: new Date().toISOString(),
      user: localStorage.getItem('username') || 'User'
    };
    
    try {
      // Try backend first
      await axios.post("/api/activities", newActivity);
      
      // Create notification for the activity
      try {
        await axios.post("/api/notifications", {
          type: "activity",
          title: `${newActivity.type}: ${newActivity.title}`,
          message: `New ${newActivity.type.toLowerCase()} logged: ${newActivity.title}${newActivity.outcome ? ` - Outcome: ${newActivity.outcome}` : ''}`,
          timestamp: new Date().toISOString(),
          read: false
        });
      } catch (notifErr) {
        console.error("Failed to create notification for activity", notifErr);
      }
      
      await fetchActivities();
    } catch (err) {
      console.error("Failed to add activity, using demo mode", err);
      // Add to local activities in demo mode
      setActivities(prev => [activityData, ...prev]);
      setServerOffline(true);
    }
    
    // Dispatch event for Dashboard to listen
    window.dispatchEvent(new CustomEvent('activity:added', {
      detail: {
        id: activityData.id,
        action: `${activityData.type}: ${activityData.title}`,
        user: activityData.user,
        timestamp: activityData.timestamp,
        type: activityData.type.toLowerCase()
      }
    }));
    
    setNewActivity({ type: "Meeting", title: "", notes: "", outcome: "" });
    setAddingActivity(false);
  };

  // Try to sync pending activities saved in localStorage
  const retryPending = async () => {
    let pending = JSON.parse(localStorage.getItem('pendingActivities') || '[]');
    if (!Array.isArray(pending) || pending.length === 0) {
      setServerOffline(false);
      return;
    }
    // Attempt to post each pending activity; iterate from last to first
    for (let i = pending.length - 1; i >= 0; i--) {
      const item = pending[i];
      try {
        const res = await axios.post('/api/activities', {
          type: item.type,
          title: item.title,
          notes: item.notes,
          outcome: item.outcome
        });
        if (res && res.data) {
          // replace local optimistic entry with server one
          setActivities(prev => prev.map(a => a.id === item.id ? res.data : a));
          // remove from pending
          pending.splice(i, 1);
        }
      } catch (err) {
        console.error('Retry failed for pending activity', err);
        // leave remaining pending items in storage
      }
    }
    localStorage.setItem('pendingActivities', JSON.stringify(pending));
    if (pending.length === 0) setServerOffline(false);
  };

  // Add reminder
  const handleAddReminder = async () => {
    if (!newReminder.task || !newReminder.due) return;
    try {
      await axios.post("/api/reminders", newReminder);
      await fetchReminders();
      setNewReminder({ task: "", due: "" });
    } catch (err) {
      console.error("Failed to add reminder", err);
    }
  };

  // Mark reminder done
  const toggleReminder = async (id, done) => {
    try {
      await axios.put(`/api/reminders/${id}`, { done: !done });
      await fetchReminders();
    } catch (err) {
      console.error("Failed to update reminder", err);
    }
  };

  // Delete reminder
  const deleteReminder = async (id) => {
    try {
      await axios.delete(`/api/reminders/${id}`);
      await fetchReminders();
    } catch (err) {
      console.error("Failed to delete reminder", err);
    }
  };

  // Filter activities and reminders by search
  const filteredActivities = activities.filter(a =>
    a && (
      (a.title && a.title.toLowerCase().includes(search.toLowerCase())) ||
      (a.notes && a.notes.toLowerCase().includes(search.toLowerCase())) ||
      (a.type && a.type.toLowerCase().includes(search.toLowerCase()))
    )
  );
  const filteredReminders = reminders.filter(r =>
    r && (
      (r.task && r.task.toLowerCase().includes(search.toLowerCase())) ||
      (r.due && r.due.toLowerCase().includes(search.toLowerCase()))
    )
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#1A1A2E] via-[#16213E] to-[#0F3460] p-8 text-white">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
              <h1 className="text-2xl font-bold text-[#00ADB5] flex items-center">
                📝 Activity Tracker & CRM Log
              </h1>
              <BackButton 
                className="bg-[#16213E] border border-[#00ADB5] text-[#00ADB5] px-3 py-1 rounded hover:bg-[#0f2a3a] ml-4"
                onClick={() => navigate(-1)}
              >
                ← Back
              </BackButton>
            </div>
        </div>

        <div className="max-w-2xl mx-auto">
          {/* Add Activity */}
          <section className="mb-10 glass-card">
            <h2 className="text-xl font-bold text-[#00ADB5] mb-4">Log Meeting / Activity</h2>
            <div className="flex flex-col md:flex-row gap-4 mb-4">
              <select
                className="rounded px-3 py-2 border border-[#00ADB5] bg-[#16213E] text-white"
                value={newActivity.type}
                onChange={e => setNewActivity(a => ({ ...a, type: e.target.value }))}
              >
                <option>Meeting</option>
                <option>Call</option>
                <option>Email</option>
                <option>Task</option>
                <option>Other</option>
              </select>
              <input
                type="text"
                placeholder="Title"
                className="rounded px-3 py-2 border border-[#00ADB5] bg-[#16213E] text-white flex-1 placeholder-[#B8C1EC] focus:outline-none"
                value={newActivity.title}
                onChange={e => setNewActivity(a => ({ ...a, title: e.target.value }))}
              />
            </div>
            <textarea
              placeholder="Discussion points / notes"
              className="rounded px-3 py-2 border border-[#00ADB5] bg-[#16213E] text-white w-full mb-3 placeholder-[#B8C1EC] focus:outline-none"
              value={newActivity.notes}
              onChange={e => setNewActivity(a => ({ ...a, notes: e.target.value }))}
            />
            <input
              type="text"
              placeholder="Outcome / follow-up"
              className="rounded px-3 py-2 border border-[#00ADB5] bg-[#16213E] text-white w-full mb-3 placeholder-[#B8C1EC] focus:outline-none"
              value={newActivity.outcome}
              onChange={e => setNewActivity(a => ({ ...a, outcome: e.target.value }))}
            />
            <button
              onClick={handleAddActivity}
              disabled={addingActivity}
              className={`bg-[#00ADB5] hover:bg-[#FF5722] text-white px-6 py-2 rounded-full font-bold shadow transition w-full md:w-auto ${addingActivity ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              {addingActivity ? 'Adding…' : 'Add Activity'}
            </button>
          </section>

          {/* Activity Timeline */}
          <section className="mb-10 glass-card">
            <h2 className="text-lg font-bold text-[#00ADB5] mb-4">Activity Timeline</h2>
            <div className="space-y-4">
              {activities.length === 0 && (
                <div className="text-gray-400 text-center">No activities logged yet.</div>
              )}
              {activities.map((a, idx) => (
                // use a stable key: prefer server id, fallback to generated id or a hash of title+timestamp
                <div key={a.id ?? a.idTemp ?? `${(a.title||'')}-${(a.timestamp||'')}-${idx}` } className="rounded-xl shadow p-4 border-l-4 border-[#00ADB5] bg-[#16213E]/60 text-white">
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-semibold text-[#00ADB5]">{a.type}: {a.title}</span>
                    <span className="text-xs text-[#B8C1EC]">{a.timestamp}</span>
                  </div>
                  <div className="text-[#B8C1EC] mb-1">{a.notes}</div>
                  {a.outcome && (
                    <div className="text-xs text-[#FF5722]">Outcome: {a.outcome}</div>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Task Reminders */}
          <section className="mb-10 glass-card">
            <h2 className="text-xl font-bold text-[#00ADB5] mb-4">Task Reminders</h2>
            <div className="flex flex-col md:flex-row gap-4 mb-4">
              <input
                type="text"
                placeholder="Task (e.g. Call Client)"
                className="rounded px-3 py-2 border border-[#00ADB5] bg-[#16213E] text-white flex-1 placeholder-[#B8C1EC] focus:outline-none"
                value={newReminder.task}
                onChange={e => setNewReminder(r => ({ ...r, task: e.target.value }))}
              />
              <input
                type="date"
                className="rounded px-3 py-2 border border-[#00ADB5] bg-[#16213E] text-white focus:outline-none"
                value={newReminder.due}
                onChange={e => setNewReminder(r => ({ ...r, due: e.target.value }))}
              />
              <button
                onClick={handleAddReminder}
                className="bg-[#00ADB5] hover:bg-[#FF5722] text-white px-6 py-2 rounded-full font-bold shadow transition"
              >
                Add Reminder
              </button>
            </div>
            <ul className="divide-y">
              {reminders.length === 0 && (
                <li className="text-[#B8C1EC] py-2 text-center">No reminders set.</li>
              )}
              {reminders.map((r, idx) => (
                <li key={r.id ?? `reminder-${idx}`} className="flex items-center justify-between py-2">
                  <div>
                    <input
                      type="checkbox"
                      checked={r.done}
                      onChange={() => toggleReminder(r.id, r.done)}
                      className="mr-2 accent-[#00ADB5]"
                    />
                    <span className={r.done ? "line-through text-[#B8C1EC]" : "text-white"}>
                      {r.task}
                    </span>
                    <span className="ml-3 text-xs text-[#B8C1EC]">
                      Due: {r.due}
                    </span>
                  </div>
                  {role === 'admin' && (
                    <button
                      onClick={() => deleteReminder(r.id)}
                      className="text-[#FF5722] hover:underline text-xs"
                    >
                      Delete
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <style>{`
          .glass-card {
            background: rgba(36, 36, 62, 0.7);
            border-radius: 1.5rem;
            box-shadow: 0 8px 32px 0 rgba(31, 38, 135, 0.37);
            backdrop-filter: blur(8px);
            -webkit-backdrop-filter: blur(8px);
            border: 1px solid rgba(255,255,255,0.18);
            padding: 2rem;
            margin-bottom: 2rem;
            transition: box-shadow 0.3s, transform 0.3s;
          }
          .glass-card:hover {
            box-shadow: 0 12px 40px 0 rgba(255, 0, 128, 0.25), 0 8px 32px 0 rgba(31, 38, 135, 0.37);
            transform: translateY(-4px) scale(1.02);
          }
        `}</style>
      </div>
    </div>
  );
}
import React, { useState, useEffect, useCallback } from "react";
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";
import confetti from "canvas-confetti";
import * as XLSX from "xlsx";
import { useSearch } from "../components/SearchContext";

const STATUS = [
  { key: "lead", label: "Lead", color: "bg-yellow-400", icon: "🟡" },
  { key: "contacted", label: "Contacted", color: "bg-blue-400", icon: "🔵" },
  { key: "client", label: "Client", color: "bg-green-400", icon: "🟢" },
  { key: "archived", label: "Archived", color: "bg-red-400", icon: "🔴" },
];

const initialPipeline = {
  lead: [],
  contacted: [],
  client: [],
  archived: [],
};

const API_BASE = process.env.REACT_APP_API_BASE || (window.location.hostname === 'localhost' ? 'http://127.0.0.1:5000' : '');

export default function LeadPipeline() {
  const themeColor = localStorage.getItem('themeColor') || '#00ADB5';
  const { searchTerm, setSearchTerm } = useSearch();
  const userId = localStorage.getItem('username');
  const role = localStorage.getItem('role') || 'user';
  const username = localStorage.getItem('username') || '';
  const isAdmin = role === 'admin';

  const [pipeline, setPipeline] = useState(initialPipeline);
  const [assignModal, setAssignModal] = useState({ open: false, card: null, status: null });
  const [drawer, setDrawer] = useState({ open: false, card: null, status: null });
  const [customStages, setCustomStages] = useState(STATUS);
  const [leadsData, setLeads] = useState([]);
  const [usersToDivide, setUsersToDivide] = useState([]);
  const [isFinalAssigned, setIsFinalAssigned] = useState(false);
  const [hasUploadedFile, setHasUploadedFile] = useState(false);

  function goBack() {
    try {
      window.history.back();
    } catch (e) {
      console.warn('Back navigation failed', e);
    }
  }

  function syncPipelineFromLeads(leads) {
    const newPipeline = {
      lead: [],
      contacted: [],
      client: [],
      archived: [],
    };
    leads.forEach(lead => {
      const status = lead.status || 'lead';
      if (newPipeline[status]) {
        newPipeline[status].push(lead);
      }
    });
    setPipeline(newPipeline);
  }

  function normalizeLeads(data) {
    if (Array.isArray(data)) return data;
    if (!data) return [];
    if (Array.isArray(data.processed)) return data.processed;
    if (Array.isArray(data.rows)) return data.rows;
    if (typeof data === 'object') return [data];
    return [];
  }

  const fetchLeads = useCallback(() => {
    const fetchUrl = isAdmin 
      ? 'http://127.0.0.1:5000/api/leads?role=admin'
      : `http://127.0.0.1:5000/api/leads?userId=${userId}`;

    fetch(fetchUrl)
      .then(res => res.json())
      .then(data => {
        const arr = normalizeLeads(data);
        setLeads(arr);
        syncPipelineFromLeads(arr);
      })
      .catch(err => console.error("Failed to fetch leads:", err));
  }, [isAdmin, userId]);

  useEffect(() => {
    fetchLeads();

    if (isAdmin) {
      fetch("http://127.0.0.1:5000/api/users")
        .then(res => res.json())
        .then(users => {
          const assignUsers = users
            .filter(u => u.role !== 'admin')
            .map(u => ({
              id: u.name || u.email,
              label: u.name || u.email
            }));
          setUsersToDivide(assignUsers);
        })
        .catch(err => console.error("Failed to fetch users:", err));
    }

    // Listen for lead updates from other users
    const handleLeadsUpdated = () => {
      fetchLeads();
    };
    
    window.addEventListener('leadsUpdated', handleLeadsUpdated);
    
    return () => {
      window.removeEventListener('leadsUpdated', handleLeadsUpdated);
    };
  }, [fetchLeads, isAdmin]);

  async function onDragEnd(result) {
    if (!result.destination) return;
    const { source, destination } = result;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    const sourceList = Array.from(pipeline[source.droppableId]);
    const [moved] = sourceList.splice(source.index, 1);
    const destList = Array.from(pipeline[destination.droppableId]);
    destList.splice(destination.index, 0, moved);

    // Update the moved lead's status
    const updatedLead = { ...moved, status: destination.droppableId };
    destList[destination.index] = updatedLead;

    setPipeline({
      ...pipeline,
      [source.droppableId]: sourceList,
      [destination.droppableId]: destList,
    });

    // Update leadsData to keep it in sync
    setLeads(prevLeads => 
      prevLeads.map(lead => 
        lead.id === moved.id ? { ...lead, status: destination.droppableId } : lead
      )
    );

    // Save status change to database
    try {
      await fetch(`http://127.0.0.1:5000/api/leads/${moved.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: destination.droppableId })
      });
      // Notify other users about the update
      window.dispatchEvent(new Event('leadsUpdated'));
    } catch (error) {
      console.error('Failed to update lead status:', error);
    }

    if (destination.droppableId === "client") {
      confetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } });
    }
  }

  function assignOwner(user) {
    const { card, status } = assignModal;
    setPipeline((prev) => ({
      ...prev,
      [status]: prev[status].map((c) =>
        c.id === card.id ? { ...c, owner: user } : c
      ),
    }));
    setAssignModal({ open: false, card: null, status: null });
  }

  async function divideLeads() {
    if (!leadsData.length || !usersToDivide.length) return;

    const uiLeads = leadsData.map((lead, idx) => {
      const user = usersToDivide[idx % usersToDivide.length];
      return {
        ...lead,
        owner: user.id,
        status: 'lead'
      };
    });

    setLeads(uiLeads);
    syncPipelineFromLeads(uiLeads);
  }

  function assignUploadedLead(idx, user) {
    setLeads(leadsData => {
      const updated = leadsData.map((lead, i) =>
        i === idx ? { ...lead, owner: user } : lead
      );
      syncPipelineFromLeads(updated);
      return updated;
    });
  }

  async function handleFinalAssign() {
    if (!isAdmin) return;
    
    try {
      const response = await fetch('http://127.0.0.1:5000/api/leads/bulk-update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(leadsData)
      });
      
      if (response.ok) {
        setIsFinalAssigned(true);
        confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
      }
    } catch (error) {
      console.error('Error saving leads:', error);
    }
  }

  const totalLeads = Object.values(pipeline).reduce((acc, arr) => acc + arr.length, 0);
  const clientCount = pipeline.client.length;
  const conversionRate = totalLeads ? Math.round((clientCount / totalLeads) * 100) : 0;

  function addStage() {
    const newKey = `custom${customStages.length}`;
    setCustomStages([
      ...customStages,
      { key: newKey, label: "New Stage", color: "bg-purple-400", icon: "🟣" },
    ]);
    setPipeline({ ...pipeline, [newKey]: [] });
  }

  function openDrawer(card, status) {
    setDrawer({ open: true, card, status });
  }

  function closeDrawer() {
    setDrawer({ open: false, card: null, status: null });
  }

  function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (evt) => {
      let leads = [];
      
      try {
        if (file.name.toLowerCase().endsWith('.csv')) {
          const text = evt.target.result;
          const lines = text.split('\n').filter(line => line.trim());
          if (lines.length < 2) return;
          
          const headers = lines[0].split(',').map(h => h.trim().toLowerCase());
          leads = lines.slice(1).map((line, idx) => {
            const values = line.split(',').map(v => v.trim());
            const lead = {};
            
            headers.forEach((header, i) => {
              const value = values[i] || '';
              if (header.includes('name')) lead.name = value;
              else if (header.includes('company')) lead.company = value;
              else if (header.includes('status')) lead.status = value.toLowerCase() || 'lead';
              else if (header.includes('owner')) lead.owner = value;
              else if (header.includes('contact')) lead.contact = value;
              else if (header.includes('value')) lead.value = parseFloat(value.replace(/[^0-9.-]/g, '')) || 0;
              else if (header.includes('notes')) lead.notes = value;
            });
            
            return {
              ...lead,
              id: `upload_${Date.now()}_${idx}`,
              status: lead.status || 'lead'
            };
          });
        } else {
          const data = new Uint8Array(evt.target.result);
          const workbook = XLSX.read(data, { type: "array" });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          const rawLeads = XLSX.utils.sheet_to_json(sheet);
          
          leads = rawLeads.map((lead, idx) => ({
            name: lead.name || lead.Name,
            company: lead.company || lead.Company,
            status: (lead.status || lead.Status || 'lead').toLowerCase(),
            owner: lead.owner || lead.Owner,
            contact: lead.contact || lead.Contact || lead.email,
            value: parseFloat(String(lead.value || lead.Value || 0).replace(/[^0-9.-]/g, '')) || 0,
            notes: lead.notes || lead.Notes,
            id: `upload_${Date.now()}_${idx}`
          }));
        }
        
        setLeads(leads);
        setHasUploadedFile(true);
        syncPipelineFromLeads(leads);
        
      } catch (error) {
        console.error('File processing error:', error);
        alert('Error processing file.');
      }
    };
    
    if (file.name.toLowerCase().endsWith('.csv')) {
      reader.readAsText(file);
    } else {
      reader.readAsArrayBuffer(file);
    }
  }

  async function updateLeadStatus(idx, newStatus) {
    const lead = leadsData[idx];
    if (!lead) return;

    setLeads(prevLeads => {
      const updated = prevLeads.map((l, i) =>
        i === idx ? { ...l, status: newStatus } : l
      );
      syncPipelineFromLeads(updated);
      return updated;
    });

    // Save status change to database if lead has a valid ID
    if (lead.id && !String(lead.id).startsWith('upload_')) {
      try {
        await fetch(`http://127.0.0.1:5000/api/leads/${lead.id}/status`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: newStatus })
        });
        // Notify other users about the update
        window.dispatchEvent(new Event('leadsUpdated'));
      } catch (error) {
        console.error('Failed to update lead status:', error);
      }
    }
  }

  function getOwnerLabel(owner) {
    if (!owner) return "Unassigned";
    const u = usersToDivide.find(x => String(x.id) === String(owner));
    return u ? u.label : String(owner);
  }

  const filteredLeads = leadsData.filter(lead =>
     (lead.name || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
     (lead.company || "").toLowerCase().includes(searchTerm.toLowerCase())
   );

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#1A1A2E] via-[#16213E] to-[#0F3460] p-8 text-white">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-3xl font-bold text-[#00ADB5]">
          {isAdmin ? 'Lead Management' : 'My Assigned Leads'}
        </h2>
        <div className="flex gap-4">
          {isAdmin && (
            <>
              <label className="cursor-pointer">
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <span className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded font-bold">
                  📤 Upload Leads
                </span>
              </label>
              <button
                onClick={divideLeads}
                className="bg-green-500 hover:bg-green-600 text-white px-4 py-2 rounded font-bold"
                disabled={!leadsData.length}
              >
                🔀 Divide Leads
              </button>
            </>
          )}
          <button onClick={goBack} className="bg-[#00ADB5] text-white px-4 py-2 rounded font-bold">
            ← Back
          </button>
        </div>
      </div>

      <div className="mb-4">
        <input
          type="text"
          placeholder="Search leads..."
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          className="px-4 py-2 rounded bg-[#16213E] text-white border border-[#00ADB5] w-64"
        />
      </div>

      {leadsData.length > 0 && isAdmin && (
        <div className="mb-8">
          <h3 className="text-lg font-bold mb-4 text-[#00ADB5]">Uploaded Leads ({leadsData.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredLeads.slice(0, 20).map((lead, idx) => (
              <div key={lead.id} className="bg-[#16213E] rounded-lg p-4 border border-[#00ADB5]">
                <div className="flex justify-between mb-2">
                  <span className="font-bold text-[#00ADB5]">
                    {lead.name || lead.company || `Lead ${idx + 1}`}
                  </span>
                  <span className={`px-2 py-1 rounded text-xs ${
                    lead.status === 'lead' ? 'bg-yellow-500' :
                    lead.status === 'contacted' ? 'bg-blue-500' :
                    lead.status === 'client' ? 'bg-green-500' : 'bg-red-500'
                  }`}>
                    {lead.status}
                  </span>
                </div>
                
                {lead.company && <div className="text-gray-300 text-sm mb-1">Company: {lead.company}</div>}
                {lead.contact && <div className="text-gray-300 text-sm mb-1">Contact: {lead.contact}</div>}
                {lead.value > 0 && <div className="text-gray-300 text-sm mb-1">Value: ${lead.value}</div>}
                <div className="text-gray-300 text-sm mb-2">Owner: {getOwnerLabel(lead.owner)}</div>
                
                <div className="flex gap-1 mb-2">
                  {usersToDivide.slice(0, 3).map(user => (
                    <button
                      key={user.id}
                      className="text-xs text-white px-2 py-1 rounded bg-gradient-to-r from-[#00ADB5] to-[#FF5722]"
                      onClick={() => assignUploadedLead(idx, user.id)}
                    >
                      {user.label.split(' ')[0]}
                    </button>
                  ))}
                </div>
                
                <select
                  value={lead.status}
                  onChange={e => updateLeadStatus(idx, e.target.value)}
                  className="w-full bg-[#232946] text-white rounded px-2 py-1 text-sm border border-[#00ADB5]"
                >
                  <option value="lead">Lead</option>
                  <option value="contacted">Contacted</option>
                  <option value="client">Client</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
            ))}
          </div>
          
          {isAdmin && (
            <div className="mt-6 flex gap-4 justify-center">
              <button
                className="bg-blue-500 hover:bg-blue-600 text-white px-6 py-2 rounded font-bold"
                onClick={handleFinalAssign}
                disabled={isFinalAssigned}
              >
                💾 Save to Database
              </button>
              <button
                className="bg-red-500 hover:bg-red-600 text-white px-6 py-2 rounded font-bold"
                onClick={() => {
                  setLeads([]);
                  setPipeline(initialPipeline);
                  setHasUploadedFile(false);
                  setIsFinalAssigned(false);
                }}
              >
                🗑️ Clear All
              </button>
            </div>
          )}
          
          {isFinalAssigned && (
            <div className="mt-4 text-center text-green-400 font-bold">
              ✅ Leads saved to database!
            </div>
          )}
        </div>
      )}

      <DragDropContext onDragEnd={onDragEnd}>
        <div className="flex gap-6 overflow-x-auto">
          {customStages.map((status) => (
            <Droppable droppableId={status.key} key={status.key}>
              {(provided) => (
                <div
                  ref={provided.innerRef}
                  {...provided.droppableProps}
                  className="flex-1 min-w-[250px] bg-[#181c2f] rounded-lg p-4 border border-[#00ADB5]"
                >
                  <div className="flex items-center gap-2 mb-4">
                    <span className={`w-3 h-3 rounded-full ${status.color}`}></span>
                    <span className="font-bold text-[#00ADB5]">{status.icon} {status.label}</span>
                  </div>
                  <div className="space-y-4 min-h-[200px]">
                    {pipeline[status.key]?.map((card, idx) => (
                      <Draggable draggableId={String(card.id)} index={idx} key={card.id}>
                        {(provided) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.draggableProps}
                            {...provided.dragHandleProps}
                            className="bg-[#16213E] rounded-lg p-4 border-l-4 border-[#00ADB5] hover:bg-[#1a2332] transition-colors"
                          >
                            <div className="font-bold text-[#00ADB5] mb-2 flex items-center justify-between">
                              <span>{card.name || 'Unnamed Lead'}</span>
                              {card.value > 0 && <span className="text-green-400 text-xs font-normal">${card.value}</span>}
                            </div>
                            
                            {card.company && (
                              <div className="text-white text-sm mb-2 font-medium">
                                🏢 {card.company}
                              </div>
                            )}
                            
                            {card.contact && (
                              <div className="text-gray-300 text-sm mb-2">
                                📧 {card.contact}
                              </div>
                            )}
                            
                            <div className="flex items-center justify-between mt-3 pt-2 border-t border-gray-600">
                              <div className="text-gray-400 text-xs">
                                👤 {getOwnerLabel(card.owner)}
                              </div>
                              <div className="text-gray-500 text-xs">
                                ID: {String(card.id).slice(-4)}
                              </div>
                            </div>
                            
                            {card.notes && (
                              <div className="text-gray-400 text-xs mt-2 italic truncate">
                                📝 {card.notes}
                              </div>
                            )}
                          </div>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                  </div>
                </div>
              )}
            </Droppable>
          ))}
        </div>
      </DragDropContext>
    </div>
  );
}
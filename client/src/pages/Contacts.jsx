import React, { useEffect, useState } from "react";
import axios from "axios";
import BackButton from "../components/BackButton";

export default function Contacts({ search = "" }) {
	const [contacts, setContacts] = useState([]);
	const [newContact, setNewContact] = useState({
		name: "",
		email: "",
		company: "",
		designation: "",
		linkedin: "",
	});

	// helper to generate a temporary id for optimistic UI
	const genTempId = () => `temp-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
	const [editingId, setEditingId] = useState(null);
	const [editContact, setEditContact] = useState({
		name: "",
		email: "",
		company: "",
		designation: "",
		linkedin: "",
	});
		const [role, setRole] = useState("user");

	useEffect(() => {
			fetchContacts();
			// Set role from localStorage if available
			const storedRole = localStorage.getItem("role");
			if (storedRole) setRole(storedRole);
		}, []);

	const fetchContacts = async () => {
		try {
			const res = await axios.get("/api/contacts");
			setContacts(res.data);
		} catch (err) {
			// Don't surface DB errors in UI here; just log and keep UI usable
			console.error('Failed to fetch contacts (server):', err?.response?.data || err.message || err);
		}
	};

	// Add contact
	const handleAdd = async (e) => {
		e.preventDefault();
		if (
			!newContact.name ||
			!newContact.email ||
			!newContact.company ||
			!newContact.designation
		)
			return;
		// Optimistic UI: add to local list immediately with a temp id
		const tempId = genTempId();
		const optimistic = { ...newContact, id: tempId };
		setContacts(prev => [optimistic, ...prev]);
		setNewContact({ name: "", email: "", company: "", designation: "", linkedin: "" });

		try {
			const res = await axios.post("/api/contacts", newContact);
			// If server returns the created contact, replace the optimistic entry
			if (res && res.data) {
				setContacts(prev => prev.map(c => (c.id === tempId ? res.data : c)));
			} else {
				// otherwise refresh from server to sync
				fetchContacts();
			}
			// notify other pages (companies) to refresh their data
			try { window.dispatchEvent(new Event('contactsUpdated')); } catch (e) { /* ignore */ }
		} catch (err) {
			// Server failed: keep optimistic contact locally so UI remains usable
			console.error('Add contact failed on server, keeping local entry:', err?.response?.data || err.message || err);
		}
	};

	// Delete contact (admin-only). Optimistic remove with revert on failure.
	const [deletingIds, setDeletingIds] = useState(new Set());
	const handleDelete = async (id) => {
		if (role !== 'admin') return; // only admin can delete
		// If it's a local-only optimistic entry, remove locally and from pendingContacts
		if (typeof id === 'string' && id.startsWith('temp-')) {
			setContacts(prev => prev.filter(c => c.id !== id));
			try {
				const pending = JSON.parse(localStorage.getItem('pendingContacts') || '[]');
				localStorage.setItem('pendingContacts', JSON.stringify(pending.filter(p => p.id !== id)));
			} catch (e) { /* ignore */ }
			return;
		}
		if (!window.confirm('Are you sure you want to delete this contact? This action cannot be undone.')) return;
		// optimistic UI remove
		const previous = contacts;
		setContacts(prev => prev.filter(c => c.id !== id));
		setDeletingIds(prev => new Set(prev).add(id));
		try {
			await axios.delete(`/api/contacts/${id}`);
			// success - clear deleting state and refetch to sync
			setDeletingIds(prev => {
				const s = new Set(prev);
				s.delete(id);
				return s;
			});
			fetchContacts();
			// notify other pages (companies) to refresh their data - this triggers company list refresh
			try { 
				window.dispatchEvent(new Event('contactsUpdated'));
				window.dispatchEvent(new Event('companiesUpdated')); // Add this to ensure companies refresh
			} catch (e) { /* ignore */ }
		} catch (err) {
			console.error('Failed to delete contact on server:', err?.response?.data || err.message || err);
			// revert UI
			setContacts(previous);
			setDeletingIds(prev => {
				const s = new Set(prev);
				s.delete(id);
				return s;
			});
			try { 
				alert('Delete failed on server. The contact has been restored.'); 
			} catch(e) {
				console.error('Failed to show alert:', e);
			}
		}
	};
	// Filter contacts by search prop from Dashboard
	// Filter contacts by search prop from Dashboard
	const filteredContacts = contacts.filter(c =>
		c && (
			(c.name && c.name.toLowerCase().includes(search.toLowerCase())) ||
			(c.email && c.email.toLowerCase().includes(search.toLowerCase())) ||
			(c.company && c.company.toLowerCase().includes(search.toLowerCase())) ||
			(c.designation && c.designation.toLowerCase().includes(search.toLowerCase())) ||
			(c.linkedin && c.linkedin.toLowerCase().includes(search.toLowerCase()))
		)
	);
	const handleEdit = (contact) => {
			setEditingId(contact.id);
			setEditContact({
				name: contact.name,
				email: contact.email,
				company: contact.company,
				designation: contact.designation,
				linkedin: contact.linkedin || "",
				phone: contact.phone || "",
				role: contact.role || "user"
			});
	};

	// ...existing code...
	const handleSave = async (id) => {
					try {
						// Send all fields, including designation and linkedin
						const contactToSend = {
							name: editContact.name || "",
							email: editContact.email || "",
							phone: editContact.phone || "",
							company: editContact.company || "",
							role: editContact.role || "user",
							designation: editContact.designation || "",
							linkedin: editContact.linkedin || ""
						};
					// If it's a temp/local contact, update locally only
					if (typeof id === 'string' && id.startsWith('temp-')) {
						setContacts(prev => prev.map(c => c.id === id ? { ...c, ...contactToSend } : c));
						setEditingId(null);
						setEditContact({ name: "", email: "", company: "", designation: "", linkedin: "", phone: "", role: "user" });
						return;
					}
					await axios.put(`/api/contacts/${id}`, contactToSend);
					fetchContacts();
					// notify other pages (companies) to refresh their data
					try { window.dispatchEvent(new Event('contactsUpdated')); } catch (e) { /* ignore */ }
						setEditingId(null);
						setEditContact({
							name: "",
							email: "",
							company: "",
							designation: "",
							linkedin: "",
							phone: "",
							role: "user"
						});
					} catch (err) {
						console.error(err);
					}
	}

	// Cancel edit
	const handleCancel = () => {
		setEditingId(null);
		setEditContact({
			name: "",
			email: "",
			company: "",
			designation: "",
			linkedin: "",
		});
	};

	return (
		<div className="app-bg p-8 text-white font-sans flex flex-col items-center">
			<div className="w-full max-w-4xl mx-auto">
				<div className="flex items-center justify-between mb-6 w-full">
					<div className="flex items-center gap-4">
						<h1 className="text-2xl font-bold text-[#00ADB5]">Contacts</h1>
						<BackButton className="bg-[#16213E] border border-[#00ADB5] text-[#00ADB5] px-3 py-1 rounded hover:bg-[#0f2a3a] ml-4">← Back</BackButton>
					</div>
				</div>
				{/* Add Contact Form */}
				<form onSubmit={handleAdd} className="flex flex-wrap gap-4 mb-8 items-end card-gradient p-6 rounded-2xl shadow-lg accent-border">
					<input type="text" placeholder="Name" className="border accent-border rounded px-3 py-2 bg-transparent text-white placeholder-gray-400" value={newContact.name} onChange={e => setNewContact({ ...newContact, name: e.target.value })} />
					<input type="email" placeholder="Email" autoComplete="email" className="border accent-border rounded px-3 py-2 bg-transparent text-white placeholder-gray-400" value={newContact.email} onChange={e => setNewContact({ ...newContact, email: e.target.value })} />
					<input type="text" placeholder="Company" className="border accent-border rounded px-3 py-2 bg-transparent text-white placeholder-gray-400" value={newContact.company} onChange={e => setNewContact({ ...newContact, company: e.target.value })} />
					<input type="text" placeholder="Designation" className="border accent-border rounded px-3 py-2 bg-transparent text-white placeholder-gray-400" value={newContact.designation} onChange={e => setNewContact({ ...newContact, designation: e.target.value })} />
					<input type="url" placeholder="LinkedIn (optional)" className="border accent-border rounded px-3 py-2 bg-transparent text-white placeholder-gray-400" value={newContact.linkedin} onChange={e => setNewContact({ ...newContact, linkedin: e.target.value })} />
					<button type="submit" className="accent-gradient text-white px-4 py-2 rounded shadow hover:scale-105 transition">Add Contact</button>
				</form>
				{/* Contacts Table */}
				<div className="card-gradient shadow-lg accent-border p-6 rounded-2xl">
						<table className="min-w-full text-sm">
							<thead>
								<tr className="bg-transparent text-[#00ADB5]">
									<th className="py-2 px-4 text-left">Name</th>
									<th className="py-2 px-4 text-left">Email</th>
									<th className="py-2 px-4 text-left">Company</th>
									<th className="py-2 px-4 text-left">Designation</th>
									<th className="py-2 px-4 text-left">LinkedIn</th>
									<th className="py-2 px-4 text-left">Actions</th>
								</tr>
							</thead>
							<tbody>
								{filteredContacts.length === 0 ? (
									<tr>
										<td colSpan={6} className="py-4 text-center text-gray-300">No contacts found.</td>
									</tr>
								) : (
									filteredContacts.map((contact) => (
										<tr key={contact.id} className={editingId === contact.id ? "border-t bg-transparent" : "border-t"}>
											{editingId === contact.id ? (
												<>
													<td className="py-2 px-4"><input type="text" className="border accent-border rounded px-2 py-1 w-full bg-transparent text-white" value={editContact.name} onChange={e => setEditContact({ ...editContact, name: e.target.value })} /></td>
													<td className="py-2 px-4"><input type="email" autoComplete="email" className="border accent-border rounded px-2 py-1 w-full bg-transparent text-white" value={editContact.email} onChange={e => setEditContact({ ...editContact, email: e.target.value })} /></td>
													<td className="py-2 px-4"><input type="text" className="border accent-border rounded px-2 py-1 w-full bg-transparent text-white" value={editContact.company} onChange={e => setEditContact({ ...editContact, company: e.target.value })} /></td>
													<td className="py-2 px-4"><input type="text" className="border accent-border rounded px-2 py-1 w-full bg-transparent text-white" value={editContact.designation} onChange={e => setEditContact({ ...editContact, designation: e.target.value })} /></td>
													<td className="py-2 px-4"><input type="url" className="border accent-border rounded px-2 py-1 w-full bg-transparent text-white" value={editContact.linkedin} onChange={e => setEditContact({ ...editContact, linkedin: e.target.value })} /></td>
													<td className="py-2 px-4 flex gap-2">
														<button type="button" onClick={() => handleSave(contact.id)} className="bg-[#00ADB5] hover:opacity-90 text-white px-3 py-1 rounded text-sm">Save</button>
														<button type="button" onClick={handleCancel} className="bg-gray-400 hover:bg-gray-500 text-white px-3 py-1 rounded text-sm">Cancel</button>
													</td>
												</>
											) : (
												<>
													<td className="py-2 px-4 text-white">{contact.name}</td>
													<td className="py-2 px-4 text-white">{contact.email}</td>
													<td className="py-2 px-4 text-white">{contact.company}</td>
													<td className="py-2 px-4 text-white">{contact.designation && contact.designation.trim() ? contact.designation : 'N/A'}</td>
													<td className="py-2 px-4">{contact.linkedin ? (<a href={contact.linkedin} target="_blank" rel="noopener noreferrer" className="text-[#00ADB5] underline">LinkedIn</a>) : (<span className="text-gray-300">N/A</span>)}</td>
													<td className="py-2 px-4 flex gap-2">
														<button type="button" onClick={() => handleEdit(contact)} className="bg-[#00ADB5] hover:opacity-90 text-white px-3 py-1 rounded text-sm">Edit</button>
														{role === "admin" && (
															<button type="button" onClick={() => handleDelete(contact.id)} className="bg-red-600 hover:bg-red-700 text-white px-3 py-1 rounded text-sm" disabled={deletingIds.has(contact.id)}>{deletingIds.has(contact.id) ? 'Deleting...' : 'Delete'}</button>
														)}
													</td>
												</>
											)}
										</tr>
									))
								)}
							</tbody>
						</table>
				</div>
			</div>
		</div>
	);
	}
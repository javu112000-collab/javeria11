import React, { useState, useEffect } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { FiBarChart2, FiUsers, FiTrendingUp, FiDollarSign, FiBell, FiMessageCircle, FiActivity, FiFileText, FiUser, FiPieChart } from 'react-icons/fi';
import axios from "axios";

const sidebarLinks = [
	{ to: "/dashboard", label: "Dashboard", icon: <FiBarChart2 /> },
	{ to: "/analytics", label: "Analytics", icon: <FiPieChart /> },
	{ to: "/reports", label: "Reports", icon: <FiFileText /> },
	{ to: "/contacts", label: "Contacts", icon: <FiUser /> },
	{ to: "/activity", label: "Activity Tracker", icon: <FiActivity /> },
	{ to: "/compliances", label: "Compliances", icon: <FiTrendingUp /> },
	{ to: "/companies", label: "Companies", icon: <FiUsers /> },
	{ to: "/notifications", label: "Notifications", icon: <FiBell /> },
	{ to: "/pipeline", label: "Lead Status Pipeline", icon: <FiTrendingUp /> },
	{ to: "/reminders", label: "Reminders", icon: <FiMessageCircle /> },
];

const DashboardLayout = () => {
	const [activeTab, setActiveTab] = useState("dashboard");
	const [unreadCount, setUnreadCount] = useState(0);
	const navigate = useNavigate();
	const themeColor = localStorage.getItem('themeColor') || '#00ADB5';
	const username = localStorage.getItem('username') || 'User';
	const role = localStorage.getItem('role') || 'user';
	const [profileImage, setProfileImage] = useState(localStorage.getItem('profileImage') || 'https://randomuser.me/api/portraits/men/32.jpg');

	// Fetch unread notifications count and sync profile image
	useEffect(() => {
		const fetchUnreadCount = async () => {
			try {
				const res = await axios.get("/api/notifications");
				const notifications = res.data || [];
				const count = notifications.filter(n => !n.read).length;
				setUnreadCount(count);
			} catch (err) {
				console.error("Failed to fetch notifications count", err);
			}
		};
		
		// Sync profile image from localStorage on mount
		setProfileImage(localStorage.getItem('profileImage') || 'https://randomuser.me/api/portraits/men/32.jpg');
		
		fetchUnreadCount();
		// Refresh count every minute
		const interval = setInterval(fetchUnreadCount, 60000);
		
		// Listen for profile image updates from navbar
		const handleProfileImageUpdate = () => {
			setProfileImage(localStorage.getItem('profileImage') || 'https://randomuser.me/api/portraits/men/32.jpg');
		};
		
		window.addEventListener('profileImageUpdated', handleProfileImageUpdate);
		
		return () => {
			clearInterval(interval);
			window.removeEventListener('profileImageUpdated', handleProfileImageUpdate);
		};
	}, []);

	// Helper: convert hex to rgba for boxShadow uses
	const hexToRgba = (hex, alpha = 1) => {
		const h = hex.replace('#','');
		const bigint = parseInt(h.length === 3 ? h.split('').map(c=>c+c).join('') : h, 16);
		const r = (bigint >> 16) & 255;
		const g = (bigint >> 8) & 255;
		const b = bigint & 255;
		return `rgba(${r}, ${g}, ${b}, ${alpha})`;
	};

	return (
		<div className="flex min-h-screen bg-gradient-to-br from-[#1A1A2E] via-[#16213E] to-[#0F3460] text-white font-sans">
			{/* Sidebar - Fixed position */}
			<aside className="fixed top-0 left-0 w-72 h-full bg-gradient-to-b from-[#16213E] to-[#0F3460] text-white shadow-xl p-6 flex flex-col z-50"
				style={{ borderRight: `1px solid ${themeColor}`, boxShadow: `0 8px 32px 0 ${hexToRgba(themeColor,0.18)}` }}>
				{/* Logo */}
				<div className="flex flex-col items-center mb-8">
					<div className="flex items-center gap-2 mb-2">
						<img src="/assets/logo1.png" alt="Logo" className="h-12 w-12 rounded-full shadow" />
						<span className="text-2xl font-extrabold tracking-wide text-[#00ADB5]"> CRM</span>
					</div>
					<div className="flex flex-col items-center mt-2">
						<img src={profileImage} alt="avatar" className="h-14 w-14 rounded-full border-2 object-cover" style={{ borderColor: themeColor }} />
						<div className="text-base font-bold text-white mt-2">{username}</div>
						<div className="text-xs" style={{ color: themeColor, fontWeight: 600 }}>{role.charAt(0).toUpperCase() + role.slice(1)}</div>
					</div>
				</div>
				{/* Navigation */}
				<nav className="flex-1 space-y-2 text-base font-medium">
					{sidebarLinks.map((item) => {
						const isActive = (item.to === "/dashboard" && activeTab === "dashboard") || (item.to !== "/dashboard" && item.to === `/${activeTab}`);
						return (
							<button
								key={item.to}
								onClick={() => {
									setActiveTab(item.to.replace("/", ""));
									navigate(item.to);
								}}
								className={
									"flex items-center gap-3 px-4 py-2 rounded-lg transition-all duration-200 font-semibold relative " +
									(isActive ? "text-white shadow" : "hover:bg-[#FF5722] text-white")
								}
								style={isActive ? { backgroundColor: themeColor, boxShadow: `0 2px 8px 0 ${hexToRgba(themeColor,0.9)}` } : {}}
							>
								<span className="text-xl relative">
									{item.icon}
									{item.to === "/notifications" && unreadCount > 0 && (
										<span className="absolute -top-2 -right-2 bg-red-500 text-white text-xs rounded-full h-5 w-5 flex items-center justify-center animate-pulse">
											{unreadCount}
										</span>
									)}
								</span>
								<span>{item.label}</span>
								{item.to === "/notifications" && unreadCount > 0 && (
									<span className="ml-auto text-xs bg-red-500 text-white px-2 py-0.5 rounded-full">
										{unreadCount} new
									</span>
								)}
							</button>
						);
					})}
					<button
						onClick={() => {
							// Preserve profile image and theme settings
							const profileImage = localStorage.getItem('profileImage');
							const themeColor = localStorage.getItem('themeColor');
							localStorage.clear();
							// Restore preserved settings
							if (profileImage) localStorage.setItem('profileImage', profileImage);
							if (themeColor) localStorage.setItem('themeColor', themeColor);
							window.location.href = "/login";
						}}
						className="block w-full mt-8 bg-gradient-to-r from-[#00ADB5] to-[#FF5722] text-white font-bold py-2 rounded-xl shadow-lg hover:scale-105 transition-transform"
					>
						Logout
					</button>
				</nav>
				{/* Sidebar Footer Illustration */}
				<div className="mt-8 pt-6 border-t border-[#00ADB5] flex flex-col items-center">
					<div className="w-32 h-20 bg-[#16213E] rounded-xl flex items-center justify-center mb-2">
						<img src="/assets/logo.png" alt="CRM Graphic" className="h-12 w-12" />
					</div>
					<div className="text-xs text-[#00ADB5] mt-2 font-semibold">CRM made friendly</div>
				</div>
			</aside>
			{/* Main content - With margin for sidebar */}
			<main className="flex-1 ml-72 min-h-screen relative">
				<Outlet />
			</main>
		</div>
	);
};

export default DashboardLayout;

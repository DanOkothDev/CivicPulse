import React, { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Home,
  LayoutGrid,
  UsersRound,
  Users,
  BarChart3,
  MapPinned,
  Map as MapIcon,
  Settings,
  Bell,
  Shield,
  ChevronDown,
  ChevronsLeft,
  LayoutDashboard,
  PlusCircle,
  FileText,
  CheckSquare,
  Trophy,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useNotifications } from "../../context/NotificationContext";
import { HEAD_ART, FOOT_ART } from "./sidebarArt";

// Measurements are in reference-screenshot pixels; SCALE fits them into the w-64 (256px) column.
const SCALE = 240 / 318;

const CSS = `
.cp-wrap{zoom:${SCALE};width:318px;height:100%;position:relative}
.cp-side{width:318px;height:100%;display:flex;flex-direction:column;position:relative;
  border-radius:22px;overflow:hidden;color:#fff;font-family:Roboto,system-ui,sans-serif;
  background:linear-gradient(180deg,#0f4478 0,#0a315b 345px,#092c55 60%,#082449 100%);
  box-shadow:0 8px 28px rgba(11,60,110,.28)}
.cp-scroll{flex:1;overflow-y:auto;scrollbar-width:none;position:relative;padding-bottom:84px}
.cp-head{height:341px;position:relative;background-size:318px 341px}
.cp-title{position:absolute;left:26px;top:94px;font:800 31px/36px Montserrat,sans-serif;letter-spacing:-.3px}
.cp-tag{position:absolute;left:26px;top:133px;font-size:17px;line-height:23.5px;color:#e3edf8}
.cp-label{font-size:13px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#a9c4e2}
.cp-role{position:absolute;left:22px;top:212px;width:274px;height:98px}
.cp-role .cp-label{position:absolute;left:19px;top:16px}
.cp-shield{position:absolute;left:19px;top:46px;width:32px;height:32px;border-radius:50%;background:#0d5796;display:grid;place-items:center}
.cp-role b{position:absolute;left:65px;top:52px;font-size:17px;line-height:20px;text-transform:capitalize}
.cp-chev{position:absolute;right:16px;top:52px}
.cp-item{display:flex;align-items:center;height:43px;padding-left:40px;gap:23px;font-size:16px;font-weight:500;color:#fff;position:relative}
.cp-item:hover{background:rgba(255,255,255,.07)}
.cp-item svg{flex:none}
.cp-item:focus-visible{outline:2px solid #38c6dc;outline-offset:-2px}
.cp-home{height:48px;margin-top:0;background:linear-gradient(90deg,#125089,#0b325c)}
.cp-group{padding:17px 0 0 27px;height:45px}
.cp-item.on{margin:0 12px 4px 10px;height:54px;padding-left:30px;border-radius:7px 27px 27px 7px;
  background:linear-gradient(90deg,#0e4a86,#1463a6);box-shadow:inset 7px 0 0 #1fa9ee}
.cp-rule{height:1px;background:rgba(169,196,226,.3);margin:15px 27px 0}
.cp-dot{position:absolute;left:268px;width:11px;height:11px;border-radius:50%;background:#fb6b78}
.cp-foot{position:absolute;left:0;bottom:0;width:318px;height:79px;background-size:318px 79px;pointer-events:none;
  text-align:center;font-size:14px;line-height:20px;padding-top:51px;box-sizing:border-box;color:#b7cbe3}
.cp-toggle{position:absolute;left:279px;top:31px;width:44px;height:44px;border:0;border-radius:50%;background:#0a3763;
  color:#fff;display:grid;place-items:center;cursor:pointer;z-index:2}
`;

export default function Sidebar({ isOpen, onClose, onCollapse }) {
  const { user, role } = useAuth();
  const { unreadCount } = useNotifications();
  const { pathname, search } = useLocation();

  const isAdmin = role === "admin";
  const isNational = isAdmin && user?.county_id == null;
  const tab = new URLSearchParams(search).get("tab");

  useEffect(() => {
    if (document.getElementById("sidebar-fonts")) return;
    const link = document.createElement("link");
    link.id = "sidebar-fonts";
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap";
    document.head.appendChild(link);
  }, []);

  const adminLink = (to, label, Icon, t) => ({
    to,
    label,
    Icon,
    active:
      pathname === "/admin" &&
      (t ? tab === t : !["invite", "analytics", "users"].includes(tab)),
  });
  const item = (to, label, Icon) => ({ to, label, Icon });

  const menus = {
    resident: [
      "Citizen Workspace",
      [
        item("/dashboard", "Dashboard", LayoutDashboard),
        item("/communities", "Communities", UsersRound),
        item("/community-map", "Community Map", MapIcon),
        item("/my-reports", "My Reports", FileText),
        item("/my-drafts", "My Drafts", CheckSquare),
        item("/community-analytics", "Community Impact", Trophy),
        item("/report/new", "Report Issue", PlusCircle),
      ],
    ],
    verifier: [
      "Verifier Triage Workspace",
      [
        item("/verifier/community", "Assigned Community work", UsersRound),
        item("/verifier/queue", "Triage Queue", LayoutDashboard),
        item("/community-map", "Spatial Inspection Map", MapIcon),
      ],
    ],
    authority: [
      "Authority Field Desk",
      [
        item("/authority/community", "Department community", UsersRound),
        item("/authority/assigned", "Assigned Incidents", LayoutDashboard),
        item("/analytics", "Municipal Hotspots", BarChart3),
        item("/community-map", "Field Navigation Map", MapIcon),
      ],
    ],
    admin: isNational
      ? [
          "National Administration",
          [
            adminLink("/admin", "National Admin workspace", LayoutGrid),
            adminLink(
              "/admin?tab=invite",
              "Official account invitations",
              PlusCircle,
              "invite",
            ),
            adminLink(
              "/admin?tab=analytics",
              "National analytics",
              BarChart3,
              "analytics",
            ),
          ],
        ]
      : [
          "County Administration",
          [
            adminLink("/admin", "County Admin workspace", LayoutGrid),
            item("/admin/community", "Community oversight", Users),
            adminLink("/admin?tab=users", "County accounts", Users, "users"),
            adminLink(
              "/admin?tab=analytics",
              "Advanced analytics",
              BarChart3,
              "analytics",
            ),
            item("/community-map", "Citywide Map", MapPinned),
          ],
        ],
  };
  const [heading, links] = menus[role] || [null, []];

  const render = ({ to, label, Icon, active = pathname === to }) => (
    <Link
      key={to}
      to={to}
      onClick={onClose}
      aria-current={active ? "page" : undefined}
      className={`cp-item${active ? " on" : ""}`}
    >
      <Icon size={23} />
      <span>{label}</span>
    </Link>
  );

  return (
    <>
      <style>{CSS}</style>
      {isOpen && (
        <div
          className="fixed inset-0 bg-[#0B5A9C]/40 z-40 lg:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed top-0 bottom-0 left-0 w-64 p-2 py-[3px] z-50 transition-transform duration-300 lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="cp-wrap">
          <div className="cp-side">
            <div className="cp-scroll">
              <div
                className="cp-head"
                style={{ backgroundImage: `url(${HEAD_ART})` }}
              >
                <div className="cp-title">CivicPulse</div>
                <div className="cp-tag">
                  Your City, Your Voice,
                  <br />
                  Your Impact.
                </div>
                <div className="cp-role">
                  <span className="cp-label">Current Role</span>
                  <span className="cp-shield">
                    <Shield size={20} />
                  </span>
                  <b>{role || "Guest"}</b>
                  <ChevronDown className="cp-chev" size={18} />
                </div>
              </div>

              <Link to="/" onClick={onClose} className="cp-item cp-home">
                <Home size={23} />
                <span>Home</span>
              </Link>

              {heading && <div className="cp-group cp-label">{heading}</div>}
              <nav>{links.map(render)}</nav>

              <div className="cp-rule" />
              <div className="cp-group cp-label">User Account</div>
              <nav>
                {render(item("/profile", "Profile & Settings", Settings))}
                <div style={{ position: "relative" }}>
                  {render(item("/notifications", "Notifications", Bell))}
                  {unreadCount > 0 && (
                    <span
                      className="cp-dot"
                      style={{ top: 16 }}
                      aria-label={`${unreadCount} unread`}
                    />
                  )}
                </div>
              </nav>
            </div>
            <div
              className="cp-foot"
              style={{ backgroundImage: `url(${FOOT_ART})` }}
            >
              © {new Date().getFullYear()} CivicPulse
            </div>
          </div>
          <button
            type="button"
            className="cp-toggle"
            aria-label="Collapse sidebar"
            onClick={onCollapse || onClose}
          >
            <ChevronsLeft size={24} />
          </button>
        </div>
      </aside>
    </>
  );
}

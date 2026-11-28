import React, { useState, useEffect } from "react";
import { User } from "@/entities/User";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ShieldCheck, Trophy, Crown, CheckCircle, XCircle, Search, UserCheck, Zap, Users, Sparkles, RotateCw } from "lucide-react";
import { toast } from "react-hot-toast";
import { cacheInvalidateAll } from "@/lib/cache";

export default function OrganisersManagement() {
  const [allUsers, setAllUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState("active"); // "active" | "all"
  const [submittingId, setSubmittingId] = useState(null);

  const fetchUsers = async () => {
    try {
      setLoading(true);
      cacheInvalidateAll(); // Force fresh fetch from Firestore
      const users = await User.list("-created_date", 500);
      setAllUsers(users || []);
    } catch (err) {
      console.error("Error fetching users for organiser management:", err);
      toast.error("Failed to load users list");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleGrantAccess = async (userId, planId = "pro", planName = "Pro Host (₹999 / Unlimited)") => {
    setSubmittingId(userId);
    try {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

      await User.update(userId, {
        is_organiser: true,
        role: "organiser",
        organiser_tier: planId,
        organiser_subscription: {
          plan_id: planId,
          plan_name: planName,
          status: "active",
          starts_at: now.toISOString(),
          expires_at: expiresAt.toISOString(),
          granted_by_admin: true
        }
      });

      toast.success(`Granted ${planName} to user! 👑`);
      fetchUsers();
    } catch (err) {
      toast.error("Failed to grant subscription: " + err.message);
    } finally {
      setSubmittingId(null);
    }
  };

  const handleRevokeAccess = async (userId) => {
    setSubmittingId(userId);
    try {
      await User.update(userId, {
        is_organiser: false,
        organiser_tier: null,
        organiser_subscription: { status: "revoked" }
      });
      toast.success("Organiser subscription revoked.");
      fetchUsers();
    } catch (err) {
      toast.error("Failed to revoke: " + err.message);
    } finally {
      setSubmittingId(null);
    }
  };

  const activeOrganisers = allUsers.filter(
    (u) =>
      (u.is_organiser === true ||
        u.role === "organiser" ||
        Boolean(u.organiser_tier) ||
        (u.organiser_subscription && u.organiser_subscription.status === "active")) &&
      u.organiser_subscription?.status !== "revoked"
  );

  const displayedList = activeTab === "active" ? activeOrganisers : allUsers;

  const filteredUsers = displayedList.filter((u) => {
    const term = searchTerm.toLowerCase().trim();
    if (!term) return true;
    return (
      (u.full_name && u.full_name.toLowerCase().includes(term)) ||
      (u.name && u.name.toLowerCase().includes(term)) ||
      (u.username && u.username.toLowerCase().includes(term)) ||
      (u.ign && u.ign.toLowerCase().includes(term)) ||
      (u.email && u.email.toLowerCase().includes(term)) ||
      (u.unique_id && u.unique_id.toLowerCase().includes(term)) ||
      (u.id && u.id.toLowerCase().includes(term))
    );
  });

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-orange-500" /> Organisers & Subscriptions Manager
            </h3>
            <p className="text-xs text-gray-400">View active esports organisers or search any user in the app to grant host passes.</p>
          </div>

          {/* Tab Filter Toggles & Refresh */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setActiveTab("active")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                  activeTab === "active"
                    ? "bg-orange-500 text-white shadow-md shadow-orange-500/20"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <Crown className="w-3.5 h-3.5" />
                Active Organisers ({activeOrganisers.length})
              </button>
              <button
                onClick={() => setActiveTab("all")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                  activeTab === "all"
                    ? "bg-orange-500 text-white shadow-md shadow-orange-500/20"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                All Users ({allUsers.length})
              </button>
            </div>
            <Button
              onClick={fetchUsers}
              disabled={loading}
              size="sm"
              variant="outline"
              className="bg-slate-950 border-slate-800 text-gray-300 hover:text-white h-9 px-3 rounded-xl text-xs font-bold"
              title="Refresh Live Data from Firestore"
            >
              <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-orange-500" : ""}`} />
            </Button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="relative w-full">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search by Name, Email, Unique ID (e.g. BH123456), or Username..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 bg-slate-950/90 border-slate-800 text-xs text-white rounded-xl focus:border-orange-500 h-10"
          />
        </div>
      </div>

      {/* List Display */}
      {loading ? (
        <div className="text-center py-12 text-xs text-gray-400 flex items-center justify-center gap-2">
          <div className="w-4 h-4 border-2 border-orange-500 border-t-transparent rounded-full animate-spin"></div>
          Loading users list...
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="text-center py-12 border border-dashed border-slate-800 rounded-2xl text-xs text-gray-500 space-y-3">
          <p>{activeTab === "active" ? "No active organisers in system yet." : "No users found matching your search."}</p>
          {activeTab === "active" && (
            <Button
              onClick={() => setActiveTab("all")}
              size="sm"
              className="bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs rounded-xl"
            >
              <Users className="w-3.5 h-3.5 mr-1" /> Browse All Users & Grant Access
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredUsers.map((u) => {
            const sub = u.organiser_subscription || {};
            const isActive = u.is_organiser && sub.status !== "revoked";
            const displayName = u.full_name || u.name || u.ign || u.username || "Player";

            return (
              <div key={u.id} className="bg-slate-900/70 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-orange-400 shrink-0 overflow-hidden">
                      {u.avatar_url ? (
                        <img src={u.avatar_url} alt={displayName} className="w-full h-full object-cover" />
                      ) : (
                        displayName[0]?.toUpperCase() || "U"
                      )}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                        {displayName}
                        {u.unique_id && (
                          <span className="text-[10px] font-mono text-cyan-400 bg-cyan-500/10 px-1.5 py-0.5 rounded border border-cyan-500/20">
                            {u.unique_id}
                          </span>
                        )}
                      </h4>
                      <p className="text-xs text-gray-400">{u.email || "No email"}</p>
                    </div>
                  </div>

                  <Badge
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                      isActive
                        ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                        : "bg-gray-800 text-gray-400 border border-gray-700"
                    }`}
                  >
                    {isActive ? sub.plan_name || "Active Host" : "Player"}
                  </Badge>
                </div>

                <div className="p-2.5 bg-slate-950/80 border border-slate-800 rounded-xl text-xs flex items-center justify-between text-gray-400">
                  <span>Role: <strong className="text-cyan-300 capitalize">{u.role || "user"}</strong></span>
                  <span>Coins: <strong className="text-amber-400">{u.coins || u.diamonds || 0} 🪙</strong></span>
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-2">
                  {isActive ? (
                    <Button
                      size="sm"
                      disabled={submittingId === u.id}
                      onClick={() => handleRevokeAccess(u.id)}
                      className="w-full font-bold text-xs bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 py-1.5 rounded-xl"
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1" /> Revoke Organiser Access
                    </Button>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5">
                      <Button
                        size="sm"
                        disabled={submittingId === u.id}
                        onClick={() => handleGrantAccess(u.id, "scrims", "Scrims Edition")}
                        className="font-bold text-[10px] bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 py-1 rounded-xl truncate"
                        title="Grant Scrims Edition Pass"
                      >
                        Scrims
                      </Button>
                      <Button
                        size="sm"
                        disabled={submittingId === u.id}
                        onClick={() => handleGrantAccess(u.id, "league", "League Edition")}
                        className="font-bold text-[10px] bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 border border-blue-500/40 py-1 rounded-xl truncate"
                        title="Grant League Edition Pass"
                      >
                        League
                      </Button>
                      <Button
                        size="sm"
                        disabled={submittingId === u.id}
                        onClick={() => handleGrantAccess(u.id, "championship", "Championship Edition")}
                        className="font-bold text-[10px] bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 border border-orange-500/40 py-1 rounded-xl truncate"
                        title="Grant Championship Edition Pass"
                      >
                        Champ
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

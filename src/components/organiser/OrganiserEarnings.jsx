import React, { useState, useEffect } from "react";
import { PaymentRequest } from "@/entities/PaymentRequest";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { DollarSign, Wallet, ArrowUpRight, CheckCircle2, Clock, AlertCircle, CreditCard, Send } from "lucide-react";
import { toast } from "react-hot-toast";

export default function OrganiserEarnings({ currentUser, myTournaments = [] }) {
  const [payouts, setPayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    amount: "",
    upiId: "",
    accountName: "",
    remarks: ""
  });

  // Calculate earnings statistics
  const totalCollectedFees = myTournaments.reduce((acc, t) => {
    const fee = Number(t.entry_fee || 0);
    const count = Number(t.joined_teams || t.current_teams || 0);
    return acc + fee * count;
  }, 0);

  // Platform commission share (e.g., 10%)
  const platformCommissionPercent = 10;
  const platformFee = Math.round((totalCollectedFees * platformCommissionPercent) / 100);
  const netEarnings = Math.max(0, totalCollectedFees - platformFee);

  const fetchPayoutRequests = async () => {
    try {
      const allRequests = await PaymentRequest.list("-created_at", 100);
      const userRequests = allRequests.filter(
        (p) => p.user_id === currentUser?.id || p.user_email === currentUser?.email
      );
      setPayouts(userRequests);
    } catch (err) {
      console.error("Error fetching payouts:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser) {
      fetchPayoutRequests();
    }
  }, [currentUser]);

  const handleRequestPayout = async (e) => {
    e.preventDefault();
    const withdrawAmount = Number(formData.amount);

    if (isNaN(withdrawAmount) || withdrawAmount <= 0) {
      toast.error("Please enter a valid withdrawal amount");
      return;
    }

    if (!formData.upiId.trim()) {
      toast.error("Please enter your UPI ID or Payment Details");
      return;
    }

    setSubmitting(true);
    try {
      await PaymentRequest.create({
        user_id: currentUser.id,
        user_name: currentUser.name || currentUser.username || "Organiser",
        user_email: currentUser.email || "",
        amount: withdrawAmount,
        type: "Organiser_Payout",
        upi_id: formData.upiId.trim(),
        account_name: formData.accountName.trim(),
        remarks: formData.remarks.trim(),
        status: "Pending",
        created_at: new Date().toISOString()
      });

      toast.success("Payout withdrawal request submitted to Admin! 🚀");
      setFormData({ amount: "", upiId: "", accountName: "", remarks: "" });
      fetchPayoutRequests();
    } catch (err) {
      console.error("Payout request error:", err);
      toast.error("Failed to submit payout request: " + err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Earnings Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 relative overflow-hidden">
          <p className="text-xs text-gray-400 font-medium">Total Collected Entry Fees</p>
          <h3 className="text-3xl font-extrabold text-white mt-1">₹{totalCollectedFees}</h3>
          <p className="text-[11px] text-gray-400 mt-1">From {myTournaments.length} hosted events</p>
          <div className="absolute top-4 right-4 p-3 bg-cyan-500/10 border border-cyan-500/20 rounded-xl text-cyan-400">
            <DollarSign className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 relative overflow-hidden">
          <p className="text-xs text-gray-400 font-medium">Platform Fee ({platformCommissionPercent}%)</p>
          <h3 className="text-3xl font-extrabold text-amber-400 mt-1">₹{platformFee}</h3>
          <p className="text-[11px] text-gray-400 mt-1">Platform maintenance fee</p>
          <div className="absolute top-4 right-4 p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-400">
            <CreditCard className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-gradient-to-br from-emerald-950/60 to-slate-900 border border-emerald-500/30 rounded-2xl p-5 relative overflow-hidden">
          <p className="text-xs text-emerald-400 font-medium">Net Organiser Payout Balance</p>
          <h3 className="text-3xl font-extrabold text-emerald-300 mt-1">₹{netEarnings}</h3>
          <p className="text-[11px] text-emerald-400/80 mt-1">Available for withdrawal</p>
          <div className="absolute top-4 right-4 p-3 bg-emerald-500/20 border border-emerald-500/30 rounded-xl text-emerald-400">
            <Wallet className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Payout Form & History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Request Payout Form */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <h3 className="text-lg font-bold text-white mb-1 flex items-center gap-2">
            <Wallet className="w-5 h-5 text-emerald-400" /> Request Earnings Payout
          </h3>
          <p className="text-xs text-gray-400 mb-5">
            Submit your withdrawal request to receive your host earnings directly in your Bank / UPI account.
          </p>

          <form onSubmit={handleRequestPayout} className="space-y-4">
            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Withdrawal Amount (₹) *</Label>
              <Input
                type="number"
                placeholder="e.g. 1000"
                value={formData.amount}
                onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                className="bg-slate-950 border-slate-800 text-sm font-bold text-emerald-400 rounded-xl focus:border-emerald-400"
                required
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">UPI ID / GPay / PhonePe *</Label>
              <Input
                placeholder="e.g. yourname@upi"
                value={formData.upiId}
                onChange={(e) => setFormData({ ...formData, upiId: e.target.value })}
                className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl focus:border-cyan-400"
                required
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Account Holder Name</Label>
              <Input
                placeholder="e.g. Rahul Sharma"
                value={formData.accountName}
                onChange={(e) => setFormData({ ...formData, accountName: e.target.value })}
                className="bg-slate-950 border-slate-800 text-xs text-white rounded-xl focus:border-cyan-400"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-gray-300 mb-1 block">Additional Notes / Remarks</Label>
              <Input
                placeholder="Optional notes for Admin..."
                value={formData.remarks}
                onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                className="bg-slate-950 border-slate-800 text-xs text-gray-300 rounded-xl focus:border-cyan-400"
              />
            </div>

            <Button
              type="submit"
              disabled={submitting}
              className="w-full font-bold text-xs bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-black py-2.5 rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 mt-2"
            >
              {submitting ? "Submitting..." : <><Send className="w-4 h-4" /> Submit Payout Request</>}
            </Button>
          </form>
        </div>

        {/* Payout History */}
        <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-lg font-bold text-white mb-1 flex items-center justify-between">
              <span>Payout History</span>
              <Badge variant="outline" className="border-slate-700 text-gray-400 text-xs font-normal">
                {payouts.length} Requests
              </Badge>
            </h3>
            <p className="text-xs text-gray-400 mb-4">Track your previous withdrawal requests & approval status.</p>

            {loading ? (
              <div className="text-center py-8 text-xs text-gray-400">Loading payout records...</div>
            ) : payouts.length === 0 ? (
              <div className="text-center py-8 text-xs text-gray-500 border border-dashed border-slate-800 rounded-xl">
                No withdrawal requests found.
              </div>
            ) : (
              <div className="space-y-3 max-h-[300px] overflow-y-auto custom-scrollbar pr-1">
                {payouts.map((p) => (
                  <div key={p.id} className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl flex items-center justify-between">
                    <div>
                      <span className="text-sm font-bold text-emerald-400">₹{p.amount}</span>
                      <p className="text-[11px] text-gray-400 font-mono mt-0.5">{p.upi_id}</p>
                    </div>

                    <Badge
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                        p.status === "Approved" || p.status === "Completed"
                          ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                          : p.status === "Rejected"
                          ? "bg-red-500/20 text-red-400 border border-red-500/30"
                          : "bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse"
                      }`}
                    >
                      {p.status || "Pending"}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

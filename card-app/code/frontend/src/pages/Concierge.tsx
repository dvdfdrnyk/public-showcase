import { motion } from "framer-motion";
import { ChevronRight, Utensils, Ticket, Plane, Headphones, Clock, CheckCircle2, Circle, Plus, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { StatusBar } from "@/components/ui/StatusBar";
import { TabBar } from "@/components/ui/TabBar";
import { conciergeCategories, conciergeRequests } from "@/lib/mockData";

type RequestStatus = "submitted" | "in_progress" | "confirmed";

const iconMap: Record<string, LucideIcon> = {
  utensils: Utensils,
  ticket: Ticket,
  plane: Plane,
  headphones: Headphones,
};

const statusConfig: Record<RequestStatus, { icon: LucideIcon; label: string; color: string }> = {
  submitted: { icon: Circle, label: "Submitted", color: "text-muted-foreground" },
  in_progress: { icon: Clock, label: "In Progress", color: "text-silver" },
  confirmed: { icon: CheckCircle2, label: "Confirmed", color: "text-positive" },
};

export default function Concierge() {
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.06 } }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 12 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } }
  };

  return (
    <div className="h-svh bg-background flex flex-col overflow-hidden">
      <StatusBar />

      <main className="flex-1 overflow-y-auto overscroll-contain pb-24">
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className="px-5 pt-2"
      >
        {/* Header */}
        <motion.div variants={itemVariants} className="mb-2">
          <h1 className="font-serif text-2xl font-medium">Concierge</h1>
          <p className="text-sm text-muted-foreground mt-1">Personal assistance, anytime</p>
        </motion.div>

        {/* Categories */}
        <motion.div variants={itemVariants} className="mt-6 mb-8">
          <h2 className="font-section text-xs mb-4">Services</h2>
          
          <div className="grid grid-cols-2 gap-3">
            {conciergeCategories.map((category) => {
              const Icon = iconMap[category.icon] || Circle;
              return (
                <button
                  key={category.id}
                  onClick={() => {
                    setSelectedCategory(category.id);
                    setShowRequestForm(true);
                  }}
                  className="standard-card text-left hover:bg-surface-elevated transition-colors"
                >
                  <div className="w-10 h-10 rounded-full bg-secondary flex items-center justify-center mb-3">
                    <Icon size={18} className="text-silver" strokeWidth={1.5} />
                  </div>
                  <h3 className="text-sm font-medium mb-1">{category.name}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">{category.description}</p>
                </button>
              );
            })}
          </div>
        </motion.div>

        {/* New Request Button */}
        <motion.button
          variants={itemVariants}
          onClick={() => setShowRequestForm(true)}
          className="w-full standard-button-primary flex items-center justify-center gap-2 mb-8"
        >
          <Plus size={18} />
          <span>New Request</span>
        </motion.button>

        {/* Active Requests */}
        <motion.div variants={itemVariants}>
          <h2 className="font-section text-xs mb-4">Active Requests</h2>

          <div className="space-y-3">
            {conciergeRequests.map((request) => {
              const status = statusConfig[request.status as RequestStatus];
              const StatusIcon = status.icon;
              
              return (
                <button key={request.id} className="standard-card w-full text-left">
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <p className="text-sm font-medium">{request.title}</p>
                      <p className="text-xs text-muted-foreground">{request.category}</p>
                    </div>
                    <div className={`flex items-center gap-1.5 ${status.color}`}>
                      <StatusIcon size={14} strokeWidth={1.5} />
                      <span className="text-xs font-medium">{status.label}</span>
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-between pt-3 border-t border-border">
                    <div>
                      <p className="text-xs text-muted-foreground">{request.date}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{request.details}</p>
                    </div>
                    <ChevronRight size={16} className="text-muted-foreground" />
                  </div>
                </button>
              );
            })}
          </div>
        </motion.div>

        {/* Request Form Modal */}
        {showRequestForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 bg-background/95 backdrop-blur-sm z-50 flex items-end"
            onClick={() => setShowRequestForm(false)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              transition={{ type: "spring", damping: 25, stiffness: 300 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-card border-t border-border rounded-t-lg p-6 pb-10"
            >
              <div className="w-10 h-1 bg-muted rounded-full mx-auto mb-6" />
              
              <h2 className="font-serif text-xl font-medium mb-6">New Request</h2>

              <div className="space-y-4">
                {/* Category */}
                <div>
                  <label className="standard-label block mb-2">
                    Category
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {conciergeCategories.map((cat) => {
                      const Icon = iconMap[cat.icon] || Circle;
                      return (
                        <button
                          key={cat.id}
                          onClick={() => setSelectedCategory(cat.id)}
                          className={`flex flex-col items-center gap-1.5 p-3 rounded-lg border transition-colors ${
                            selectedCategory === cat.id
                              ? "bg-secondary border-border"
                              : "border-transparent hover:bg-secondary/50"
                          }`}
                        >
                          <Icon size={18} className="text-silver" strokeWidth={1.5} />
                          <span className="text-[10px] text-muted-foreground">{cat.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Request Details */}
                <div>
                  <label className="standard-label block mb-2">
                    Request Details
                  </label>
                  <textarea
                    placeholder="Describe your request..."
                    rows={3}
                    className="w-full bg-secondary border border-border rounded-lg px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none"
                  />
                </div>

                {/* Preferred Date/Time */}
                <div>
                  <label className="standard-label block mb-2">
                    Preferred Date & Time
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Saturday evening, Feb 15"
                    className="w-full bg-secondary border border-border rounded-lg px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>

                {/* Budget */}
                <div>
                  <label className="standard-label block mb-2">
                    Budget (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., $500-1000"
                    className="w-full bg-secondary border border-border rounded-lg px-4 py-3 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>

                {/* Submit */}
                <button 
                  onClick={() => setShowRequestForm(false)}
                  className="w-full standard-button-primary mt-4"
                >
                  Submit Request
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </motion.div>
      </main>

      <TabBar />
    </div>
  );
}

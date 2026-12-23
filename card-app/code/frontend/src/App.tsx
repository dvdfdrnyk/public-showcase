import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import SignIn from "./pages/SignIn";
import Dashboard from "./pages/Dashboard";
import Card from "./pages/Card";
import Invest from "./pages/Invest";
// Concierge hidden — not in product model per CMO. Import preserved for future reuse.
// import Concierge from "./pages/Concierge";
import Transfer from "./pages/Transfer";
import Settings from "./pages/Settings";
import NotFound from "./pages/NotFound";
import { ScrollToTop } from "@/components/ScrollToTop";
import { LinkedAccountsProvider } from "@/lib/LinkedAccountsContext";
import { DataSourceProvider } from "@/lib/DataSourceContext";
import { CardScenarioProvider } from "@/lib/CardScenarioContext";
import { SimStreamProvider } from "@/lib/SimStreamContext";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <DataSourceProvider>
        <CardScenarioProvider>
          <LinkedAccountsProvider>
            <SimStreamProvider>
              <Toaster />
              <Sonner />
              <div className="dark">
                <BrowserRouter>
                  <ScrollToTop />
                  <Routes>
                    <Route path="/" element={<SignIn />} />
                    <Route path="/dashboard" element={<Dashboard />} />
                    <Route path="/card" element={<Card />} />
                    <Route path="/invest" element={<Invest />} />
                    {/* <Route path="/concierge" element={<Concierge />} /> */}
                    <Route path="/pay" element={<Transfer mode="pay" />} />
                    <Route path="/transfer" element={<Transfer mode="transfer" />} />
                    <Route path="/settings" element={<Settings />} />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </BrowserRouter>
              </div>
            </SimStreamProvider>
          </LinkedAccountsProvider>
        </CardScenarioProvider>
      </DataSourceProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;

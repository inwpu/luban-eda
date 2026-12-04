import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LiveProvider } from "./live.tsx";
import { Layout } from "./components/Layout.tsx";
import { Overview } from "./pages/Overview.tsx";
import { Cases } from "./pages/Cases.tsx";
import { CaseDetail } from "./pages/CaseDetail.tsx";
import { Runs } from "./pages/Runs.tsx";
import { Compare } from "./pages/Compare.tsx";
import { RunDetail } from "./pages/RunDetail.tsx";
import { Workbench } from "./pages/Workbench.tsx";
import { Settings } from "./pages/Settings.tsx";

export default function App() {
  return (
    <BrowserRouter>
      <LiveProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Overview />} />
            <Route path="cases" element={<Cases />} />
            <Route path="cases/:id" element={<CaseDetail />} />
            <Route path="runs" element={<Runs />} />
            <Route path="runs/:id" element={<RunDetail />} />
            <Route path="compare" element={<Compare />} />
            <Route path="workbench" element={<Workbench />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </LiveProvider>
    </BrowserRouter>
  );
}

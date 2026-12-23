// Tab 1 — Portfolio Setup. Beta 6 source: lines 1189-1512.
// Two-column split (450px left, 1fr right) plus a full-width correlation
// heatmap card below.

import PortfolioNameCard from './PortfolioNameCard.jsx';
import PositionTable from './PositionTable.jsx';
import PerTickerParams from './PerTickerParams.jsx';
import ModelParamsCard from './ModelParamsCard.jsx';
import JumpDiffusionCard from './JumpDiffusionCard.jsx';
import PositionSummary from './PositionSummary.jsx';
import QuickLoadCard from './QuickLoadCard.jsx';
import CsvFormatNote from './CsvFormatNote.jsx';
import SettingsCard from './SettingsCard.jsx';
import RunControls from './RunControls.jsx';
import CorrHeatmapCard from './CorrHeatmapCard.jsx';

export default function SetupTab() {
  return (
    <>
      <div className="split-layout">
        <div>
          <PortfolioNameCard />
          <PositionTable />
          <PerTickerParams />
          <ModelParamsCard />
          <JumpDiffusionCard />
        </div>
        <div>
          <PositionSummary />
          <QuickLoadCard />
          <CsvFormatNote />
          <SettingsCard />
          <RunControls />
        </div>
      </div>
      <CorrHeatmapCard />
    </>
  );
}

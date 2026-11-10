export function DashboardLoading() {
  return <main className="dashboard dashboard-loading" aria-busy="true" aria-label="Loading workspace">
    <div className="loading-mark">P<span>ProjectFlow</span></div>
    <div className="loading-lines"><div /><div /><div /></div>
    <p role="status">Opening your workspace…</p>
  </main>;
}

// The experiment the user is looking at stays the same when moving between the analysis and the service records.
const KEY = "rootlens.selectedRun";
export const getSelectedRun = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
export const setSelectedRun = (id) => { try { if (id) localStorage.setItem(KEY, id); } catch { /* storage unavailable */ } };

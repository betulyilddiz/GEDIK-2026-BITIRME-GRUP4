// Model çalışmasının sonuçları + hibrit yöntem (hibrit yalnız tek tek sayıları hesaplanabilen ölçütlerle; kök neden sıralaması ölçülmedi, "—" gösterilir).
import { studyConditions, studyOverall } from "./calismaSonuclari";
import { ekDeneyler } from "./ekDeneyler";

export const overallAll = { ...studyOverall, ens_hib: ekDeneyler.overall };
export const conditionsAll = Object.fromEntries(Object.entries(studyConditions).map(([key, group]) => [key,
  ekDeneyler.conditions[key] ? { ...group, methods: { ...group.methods, ens_hib: ekDeneyler.conditions[key] } } : group]));

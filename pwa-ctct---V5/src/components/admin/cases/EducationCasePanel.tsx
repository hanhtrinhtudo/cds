import React from "react";
import CaseCard from "./CaseCard";
import { EducationCase, EducationCaseStatus } from "./caseTypes";

export default function EducationCasePanel({ cases, onStatus, onAddAction }: { cases: EducationCase[]; onStatus: (id: string, status: EducationCaseStatus) => void; onAddAction: (id: string, detail: string) => void }) {
  if (!cases.length) return null;
  return <section className="space-y-3" aria-label="Bản nháp vụ việc"><div className="space-y-3">{cases.map(item => <CaseCard key={item.id} item={item} onStatus={status => onStatus(item.id, status)} onAddAction={detail => onAddAction(item.id, detail)} />)}</div></section>;
}


import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Menu, Monitor, Pencil, Settings, Trash2, X } from "lucide-react";
import { ComplaintPicker } from "@/components/complaint-picker";
import { defaultComplaints } from "@/lib/complaints";
import type { ConnectedBoard } from "@/lib/connected-board";
import { StatusBoard } from "@/components/status-board";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { PatientMovement, PatientSurface, PatientDropTarget } from "@/components/patient-movement";
import type { PatientRef } from "@/components/patient-movement";
import type {
  Bed,
  BedStatus,
  Disposition,
  DispositionCategory,
  Incoming,
  Pod,
  Triage,
} from "@/lib/tent-data";
import {
  BEDS_PER_POD,
  dispositionCategories,
  emptyPod,
  initialDispositions,
  initialIncoming,
  initialPods,
  isPoolPod,
  numberPodBeds,
} from "@/lib/tent-data";

const statusTile: Record<BedStatus, string> = {
  open: "bg-status-open/15 border-status-open/50 text-status-open",
  occupied: "bg-status-occupied border-status-occupied text-background",
  cleaning: "bg-status-cleaning/40 border-status-cleaning text-muted-foreground",
};

const statusLabel: Record<BedStatus, string> = {
  open: "Open",
  occupied: "Occupied",
  cleaning: "Cleaning",
};

const triageLabel: Record<Triage, string> = {
  untriaged: "Untriaged",
  immediate: "Red",
  delayed: "Yellow",
  minor: "Green",
};

const triageBedTile: Record<Triage, string> = {
  untriaged: "bg-muted/70 border-muted-foreground/60 text-foreground",
  immediate: "bg-status-critical border-status-critical text-foreground",
  delayed: "bg-status-occupied border-status-occupied text-background",
  minor: "bg-status-open border-status-open text-background",
};

const dispositionTone: Record<DispositionCategory, string> = {
  discharged: "border-muted-foreground/60",
  ems: "border-status-critical/80",
  other: "border-signal/70",
};

const triageOptions: Triage[] = ["untriaged", "immediate", "delayed", "minor"];
const podColorOptions = ["#ef4444", "#f59e0b", "#22c55e", "#06b6d4", "#8b5cf6", "#ec4899"];
const otherComplaintValue = "Other";
const complaintOptions = [...defaultComplaints, otherComplaintValue];
const FrequentComplaintsContext = createContext<string[]>([]);
const ComplaintOptionsContext = createContext<string[]>(complaintOptions);

const PODS_STORAGE_KEY = "tent-board-pods-v3";
const INCOMING_STORAGE_KEY = "tent-board-incoming-v1";
const DISPOSITION_STORAGE_KEY = "tent-board-dispositions-v1";
const EVENT_NAME_STORAGE_KEY = "tent-board-event-name-v1";
const DEFAULT_EVENT_NAME = "Finish Line Medical";

type PatientSummary = {
  bib: string;
  triage?: Triage | undefined;
  complaint?: string | undefined;
  operationalStatus?: string | undefined;
};

type EditPatientRef =
  { kind: "bed"; podId: string; bedId: string } | { kind: "incoming"; incomingId: string };

const DispositionActionContext = createContext<
  ((ref: PatientRef, bib: string, category: DispositionCategory) => void) | null
>(null);

function PatientDispositionMenu({ source, bib }: { source: PatientRef; bib: string }) {
  const requestDisposition = useContext(DispositionActionContext);
  return (
    <select
      aria-label={`Disposition patient ${bib}`}
      value=""
      onChange={(event) =>
        requestDisposition?.(source, bib, event.target.value as DispositionCategory)
      }
      className="min-h-11 w-full min-w-0 rounded-sm border border-border bg-background px-1 text-[10px] text-foreground"
    >
      <option value="" disabled>
        Disposition
      </option>
      {dispositionCategories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.label}
        </option>
      ))}
    </select>
  );
}

function formatBoardTime() {
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

function loadStoredArray<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T[];
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function loadStoredText(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function normalizeBedStatus(status: unknown): BedStatus {
  if (status === "open" || status === "cleaning") return status;
  return "occupied";
}

function normalizeTriage(triage: unknown): Triage {
  if (
    triage === "immediate" ||
    triage === "delayed" ||
    triage === "minor" ||
    triage === "untriaged"
  ) {
    return triage;
  }

  return "untriaged";
}

function normalizeStoredPods(pods: Pod[]): Pod[] {
  return numberPodBeds(pods).map((pod, index) => ({
    ...pod,
    color:
      typeof pod.color === "string" ? pod.color : podColorOptions[index % podColorOptions.length]!,
    closed: pod.closed === true,
    capabilities: Array.isArray(pod.capabilities) ? pod.capabilities : [],
    beds: pod.beds.map((bed) => ({
      ...bed,
      status: normalizeBedStatus(bed.status),
      triage: bed.bib ? normalizeTriage(bed.triage) : undefined,
    })),
  }));
}

function normalizeStoredIncoming(incoming: Incoming[]): Incoming[] {
  return incoming.map((patient) => ({
    ...patient,
    triage: normalizeTriage(patient.triage),
  }));
}

function normalizeStoredDispositions(dispositions: Disposition[]): Disposition[] {
  const supported = new Set<DispositionCategory>(
    dispositionCategories.map((category) => category.id),
  );
  return dispositions.filter((item): item is Disposition => supported.has(item.category));
}

function parseCapabilities(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

function addCapabilityToList(capabilities: string[], capability: string): string[] {
  const clean = capability.trim();
  if (!clean) return capabilities;

  const exists = capabilities.some((item) => item.toLowerCase() === clean.toLowerCase());
  return exists ? capabilities : [...capabilities, clean];
}

function removeCapabilityFromList(capabilities: string[], capability: string): string[] {
  return capabilities.filter((item) => item !== capability);
}

function complaintOptionFor(value: string) {
  return complaintOptions.find((option) => option.toLowerCase() === value.toLowerCase());
}

function complaintSelectionFor(complaint: string | undefined) {
  const option = complaint ? complaintOptionFor(complaint) : undefined;
  if (option) {
    return { choice: option, other: "" };
  }

  return { choice: complaint ? otherComplaintValue : "", other: complaint ?? "" };
}

function complaintFromSelection(choice: string, other: string) {
  if (choice === otherComplaintValue) return other.trim();
  return choice.trim();
}

function patientFromBed(bed: Bed): PatientSummary {
  return {
    bib: bed.bib ?? "",
    triage: bed.triage,
    complaint: bed.complaint,
    operationalStatus: bed.operationalStatus,
  };
}

function patientFromIncoming(patient: Incoming): PatientSummary {
  return {
    bib: patient.bib,
    triage: patient.triage,
    complaint: patient.complaint,
    operationalStatus: patient.operationalStatus,
  };
}

function clearBed(bed: Bed, status: BedStatus): Bed {
  return {
    ...bed,
    status,
    bib: undefined,
    since: undefined,
    arrivedAt: undefined,
    triage: undefined,
    complaint: undefined,
    operationalStatus: undefined,
  };
}

function dispositionRecord(
  category: DispositionCategory,
  patient: PatientSummary,
  from: string,
  description?: string,
): Disposition {
  return {
    id: `${Date.now()}-${patient.bib}-${category}`,
    bib: patient.bib,
    category,
    time: formatBoardTime(),
    from,
    triage: patient.triage,
    complaint: patient.complaint,
    description,
  };
}

function bedTileTone(bed: Bed) {
  if (bed.status === "occupied") {
    return triageBedTile[bed.triage ?? "untriaged"];
  }

  return statusTile[bed.status];
}

function isCleaningBed(bed: Bed) {
  return bed.status === "cleaning" && !bed.bib && !bed.reserved;
}

function BedTile({
  bed,
  podId,
  disabled = false,
  className = "",
  onEdit,
  onReady,
}: {
  bed: Bed;
  podId: string;
  disabled?: boolean;
  className?: string;
  onEdit?: (() => void) | undefined;
  onReady?: (() => void) | undefined;
}) {
  if (onReady && isCleaningBed(bed)) {
    return (
      <button
        type="button"
        onClick={onReady}
        aria-label={`Mark bed ${bed.label} ready`}
        title={`Mark bed ${bed.label} ready`}
        className={`patient-surface flex min-h-11 min-w-0 cursor-pointer touch-manipulation flex-col items-center justify-center rounded-sm border px-1 py-1 font-mono ${bedTileTone(bed)}`}
      >
        <span className="block w-full truncate text-center text-xs font-bold">CLR</span>
        <span className="block w-full truncate text-center text-[10px] leading-3">{bed.label}</span>
      </button>
    );
  }
  return (
    <PatientDropTarget
      target={
        !disabled && (bed.status === "open" || bed.reserved) ? { kind: "bed", podId, bedId: bed.id } : undefined
      }
      className="min-w-0 rounded-sm"
    >
      <PatientSurface
        source={!disabled && bed.bib ? { kind: "bed", podId, bedId: bed.id } : undefined}
        bib={bed.bib}
        onEdit={onEdit}
        className={`flex min-h-11 min-w-0 flex-col items-center justify-center rounded-sm border px-1 py-2 font-mono ${bedTileTone(bed)} ${className}`}
      >
        <span
          title={bed.bib ? `#${bed.bib}` : bed.label}
          className="block w-full truncate text-center text-xs font-bold"
        >
          {bed.bib ?? (bed.status === "cleaning" ? "CLR" : bed.label)}
        </span>
        {bed.reserved && <span className="text-xs font-bold">In pool</span>}
        {bed.bib && bed.complaint && (
          <span
            title={bed.complaint}
            className="block w-full truncate text-center font-sans text-[10px] leading-3"
          >
            {bed.complaint}
          </span>
        )}
      </PatientSurface>
      {bed.bib && onEdit && (
        <PatientDispositionMenu source={{ kind: "bed", podId, bedId: bed.id }} bib={bed.bib} />
      )}
    </PatientDropTarget>
  );
}

function PatientCard({
  patient,
  locationLabel,
  source,
  onEdit,
  dispositionSource,
  arrivalAction,
}: {
  patient: PatientSummary;
  locationLabel: string;
  source?: PatientRef | undefined;
  onEdit?: (() => void) | undefined;
  dispositionSource?: PatientRef | undefined;
  arrivalAction?: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <PatientSurface
        source={source}
        bib={patient.bib}
        onEdit={onEdit}
        className={`flex min-w-0 flex-wrap items-center gap-2 rounded-md border px-3 py-2.5 ${triageBedTile[patient.triage ?? "untriaged"]}`}
      >
        <span className="max-w-full break-all font-mono text-lg font-extrabold">
          #{patient.bib}
        </span>
        <div className="min-w-0 flex-1 basis-24">
          <p className="break-words text-sm font-semibold">
            {patient.complaint || "Needs placement"}
          </p>
          <p className="text-xs">{triageLabel[patient.triage ?? "untriaged"]}</p>
          {patient.operationalStatus && (
            <p className="break-words text-xs">{patient.operationalStatus}</p>
          )}
        </div>
        <div className="ml-auto flex max-w-36 flex-col items-end gap-1 text-right">
          <span className="font-mono text-[10px]">{locationLabel}</span>
          {arrivalAction}
        </div>
      </PatientSurface>
      {onEdit && (dispositionSource || source) && (
        <PatientDispositionMenu source={(dispositionSource || source)!} bib={patient.bib} />
      )}
    </div>
  );
}

function ComplaintField({
  choice,
  other,
  onChoiceChange,
  onOtherChange,
}: {
  choice: string;
  other: string;
  onChoiceChange: (value: string) => void;
  onOtherChange: (value: string) => void;
}) {
  const available = useContext(ComplaintOptionsContext);
  const frequent = useContext(FrequentComplaintsContext);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ComplaintPicker frequent={frequent} value={choice} options={available} onChange={onChoiceChange} />
      {choice === otherComplaintValue && (
        <label>
          Other complaint
          <input
            value={other}
            onChange={(e) => onOtherChange(e.target.value)}
            placeholder="Enter complaint"
            className="min-w-0 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
            required
          />
        </label>
      )}
    </div>
  );
}

function IncomingCard({
  patient,
  disabled,
  onEdit,
  plannedPod,
  onArrive,
}: {
  patient: Incoming;
  disabled: boolean;
  onEdit: () => void;
  plannedPod?: Pod | undefined;
  onArrive?: (() => void) | undefined;
}) {
  const unavailable = !plannedPod ? "Planned pod unavailable" : plannedPod.closed ? "Planned pod closed" : !plannedPod.beds.some(bed => bed.status === "open") ? "Planned pod full" : "";
  return (
    <div className="min-w-0">
      <PatientCard
        patient={patientFromIncoming(patient)}
        locationLabel={[patient.plannedPodName ? `Planned: ${patient.plannedPodName}` : "Incoming", patient.eta ? `ETA ${patient.eta}` : ""].filter(Boolean).join(" · ")}
        source={disabled ? undefined : { kind: "incoming", incomingId: patient.id }}
        onEdit={disabled ? undefined : onEdit}
        arrivalAction={patient.plannedPodId && onArrive && (
        <span onPointerDown={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} onTouchStart={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
        <button
          type="button"
          disabled={disabled || !!unavailable}
          onClick={onArrive}
          aria-label={`Arrive patient ${patient.bib} in ${plannedPod?.name ?? "planned pod"}`}
          className="patient-arrival-button rounded-sm bg-signal px-2 py-1 text-[11px] font-bold leading-none text-background disabled:cursor-not-allowed disabled:opacity-50"
        >
          {unavailable ? `${plannedPod?.name ?? "Pod"} ${plannedPod?.closed ? "closed" : plannedPod ? "full" : "unavailable"}` : "Arrive →"}
        </button>
        </span>
      )}
      />
      {patient.source && (
        <p className="mt-1 truncate text-xs text-muted-foreground">{patient.source}</p>
      )}
    </div>
  );
}

function podCounts(pod: Pod) {
  return {
    open: pod.closed ? 0 : pod.beds.filter((bed) => bed.status === "open").length,
    total: pod.beds.length,
  };
}

export function PodCard({
  pod,
  selected,
  setup,
  onSelect,
  onEdit,
  onEditPatient,
  readyAction,
  readOnly = false,
  layoutLocked = false,
  incomingCount = 0,
}: {
  pod: Pod;
  selected: boolean;
  setup: boolean;
  readOnly?: boolean;
  layoutLocked?: boolean;
  incomingCount?: number;
  onSelect: () => void;
  onEdit: () => void;
  onEditPatient: (podId: string, bed: Bed) => void;
  readyAction?: (bed: Bed) => (() => void) | undefined;
}) {
  const { open, total } = podCounts(pod);
  return (
    <article
      style={{ borderLeftColor: pod.color, borderLeftWidth: 4 }}
      className={`min-w-0 rounded-md border bg-card p-2 sm:p-3 ${selected ? "border-signal" : "border-border"}`}
    >
      <div className="mb-2 flex min-w-0 items-start gap-1">
        <button
          type="button"
          onClick={onSelect}
          aria-expanded={selected}
          className="min-h-11 min-w-0 flex-1 text-left"
        >
          <h3 className="break-words text-xs font-semibold sm:text-sm">{pod.name}</h3>
          {incomingCount > 0 && <span className="pod-incoming-badge">{incomingCount} incoming</span>}
          <p className="text-[10px] text-muted-foreground">
            {pod.closed
              ? "Closed"
              : `${pod.beds.filter((bed) => bed.status === "occupied").length}/${total} occupied · ${open} open`}
          </p>
        </button>
        {!readOnly && !layoutLocked && <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${pod.name}`}
          title={`Edit ${pod.name}`}
          className="flex size-11 shrink-0 items-center justify-center rounded-sm bg-signal text-background"
        >
          <Pencil size={16} />
        </button>}
      </div>
      <div
        className={`grid gap-1.5 ${pod.beds.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}
      >
        {pod.beds.map((bed) => (
          <BedTile
            key={bed.id}
            bed={bed}
            podId={pod.id}
            disabled={readOnly || setup || (!!pod.closed && !bed.bib)}
            className={pod.closed && !bed.bib ? "opacity-35" : ""}
            onEdit={!readOnly && !setup && bed.bib ? () => onEditPatient(pod.id, bed) : undefined}
            onReady={!readOnly && !setup ? readyAction?.(bed) : undefined}
          />
        ))}
      </div>
      <div className="mt-2 hidden min-w-0 text-xs text-muted-foreground sm:block">
        {pod.zone && <p className="truncate">{pod.zone}</p>}
        {pod.note && <p className="truncate text-signal">{pod.note}</p>}
        {pod.capabilities.length > 0 && <p className="truncate">{pod.capabilities.join(", ")}</p>}
      </div>
    </article>
  );
}

function PodColorPresets({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (color: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1" aria-label="Pod color presets">
      {[
        ["Orange", "#f97316"],
        ["Yellow", "#facc15"],
        ["Cyan", "#06b6d4"],
      ].map(([name, color]) => (
        <button
          key={color}
          type="button"
          aria-label={`${name} pod color`}
          title={name}
          aria-pressed={value === color}
          onClick={() => onChange(color!)}
          className={`flex size-11 items-center justify-center rounded-sm border ${value === color ? "ring-2 ring-signal" : "border-border"}`}
        >
          <span className="size-6 rounded-sm" style={{ backgroundColor: color }} />
        </button>
      ))}
    </div>
  );
}

function PodEditor({
  pod,
  onSave,
  onClose,
  onRemove,
}: {
  pod: Pod;
  onSave: (pod: Pod) => void;
  onClose: () => void;
  onRemove: () => boolean;
}) {
  const [draft, setDraft] = useState(pod);
  const [capability, setCapability] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(pod) || !!capability.trim();
  const close = () => {
    if (!dirty || window.confirm("Discard unsaved pod changes?")) onClose();
  };
  const addCapability = () => {
    setDraft({ ...draft, capabilities: addCapabilityToList(draft.capabilities, capability) });
    setCapability("");
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="board-modal">
        <DialogTitle>Edit pod</DialogTitle>
        <DialogDescription className="sr-only">Pod settings</DialogDescription>
        <form
          className="editor-form grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim()) return;
            onSave({
              ...draft,
              name: draft.name.trim(),
              capabilities: addCapabilityToList(draft.capabilities, capability),
            });
          }}
        >
          <label>
            Pod name
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              required
            />
          </label>
          <label>
            Zone / location
            <input
              value={draft.zone}
              onChange={(e) => setDraft({ ...draft, zone: e.target.value })}
            />
          </label>
          <label>
            Operational note
            <input
              value={draft.note ?? ""}
              onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            />
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <label>
              Pod color
              <input
                type="color"
                value={draft.color}
                onChange={(e) => setDraft({ ...draft, color: e.target.value })}
              />
            </label>
            <PodColorPresets
              value={draft.color}
              onChange={(color) => setDraft({ ...draft, color })}
            />
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!draft.closed}
                onChange={(e) => setDraft({ ...draft, closed: e.target.checked })}
              />
              Closed to new assignments
            </label>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm">Capabilities</legend>
            <div className="mb-2 flex flex-wrap gap-2">
              {draft.capabilities.map((item) => (
                <span
                  key={item}
                  className="inline-flex max-w-full items-center rounded-sm border pl-2 text-sm"
                >
                  <span className="break-all">{item}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${item}`}
                    title={`Remove ${item}`}
                    className="flex size-11 shrink-0 items-center justify-center text-status-critical"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        capabilities: removeCapabilityFromList(draft.capabilities, item),
                      })
                    }
                  >
                    <X size={16} />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                aria-label="New capability"
                value={capability}
                onChange={(e) => setCapability(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCapability();
                  }
                }}
              />
              <button type="button" onClick={addCapability} className="border px-3">
                Add
              </button>
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="rounded-sm bg-signal px-4 text-background">
              Save
            </button>
            <button type="button" onClick={close} className="rounded-sm border px-4">
              Cancel
            </button>
            <button
              type="button"
              disabled={pod.beds.some((bed) => !!bed.bib)}
              onClick={() => {
                if (onRemove()) onClose();
              }}
              className="ml-auto flex items-center gap-2 rounded-sm border border-status-critical px-3 text-status-critical disabled:opacity-40"
            >
              <Trash2 size={16} />
              Remove pod
            </button>
          </div>
          {pod.beds.some((bed) => !!bed.bib) && (
            <p className="text-xs text-muted-foreground">
              Move or disposition active patients before removing this pod.
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PodDetail({
  pod,
  onClose,
  onClearBed,
  canClearBed,
  onEditPatient,
}: {
  pod: Pod;
  onClose: () => void;
  onClearBed: (bed: Bed) => void;
  canClearBed: (bed: Bed) => boolean;
  onEditPatient: (podId: string, bed: Bed) => void;
}) {
  const { open, total } = podCounts(pod);
  const patients = pod.beds.filter((bed) => bed.bib);
  const openBeds = pod.closed ? [] : pod.beds.filter((bed) => bed.status === "open");
  const cleaningBeds = pod.beds.filter((bed) => bed.status === "cleaning");

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        style={{ borderLeftColor: pod.color, borderLeftWidth: 5 }}
        className="board-modal flex flex-col gap-3"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <DialogTitle className="break-words pr-10">{pod.name}</DialogTitle>
            <DialogDescription className="mt-2 text-[11px] text-muted-foreground">
              {pod.zone} - {pod.closed ? "closed to new assignments" : `${open} open beds`}
            </DialogDescription>
            {pod.note && <p className="mt-1 text-[11px] font-semibold text-signal">{pod.note}</p>}
          </div>
        </div>

        <div className="flex flex-wrap gap-4 border-y border-border py-2 font-mono">
          <div>
            <div className="text-[9px] font-bold uppercase text-muted-foreground">Open beds</div>
            <div className="text-xl font-extrabold text-status-open">
              {open}
              <span className="text-sm text-muted-foreground"> / {total}</span>
            </div>
          </div>
          {pod.closed && (
            <div>
              <div className="text-[9px] font-bold uppercase text-muted-foreground">Pod status</div>
              <div className="text-xs font-bold uppercase tracking-widest text-status-critical">
                Closed
              </div>
            </div>
          )}
          <div className="min-w-0">
            <div className="text-[9px] font-bold uppercase text-muted-foreground">Capabilities</div>
            <div className="text-xs font-medium text-foreground">
              {pod.capabilities.length > 0 ? pod.capabilities.join(", ") : "-"}
            </div>
          </div>
          {openBeds.length > 0 && (
            <div className="min-w-0">
              <div className="text-[9px] font-bold uppercase text-muted-foreground">Open beds</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {openBeds.map((bed) => (
                  <BedTile key={bed.id} bed={bed} podId={pod.id} disabled className="w-11" />
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          {patients.length === 0 && (
            <p className="text-xs text-muted-foreground">No patients currently in this pod.</p>
          )}
          {patients.map((bed) => (
            <PatientCard
              key={bed.id}
              patient={patientFromBed(bed)}
              dispositionSource={{ kind: "bed", podId: pod.id, bedId: bed.id }}
              locationLabel={bed.reserved ? `${bed.label} - In pool` : `${bed.label} - in ${bed.since ?? "--:--"}`}
              onEdit={() => onEditPatient(pod.id, bed)}
            />
          ))}
        </div>

        {cleaningBeds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Turnover
            </span>
            {cleaningBeds.map((bed) => (
              <button
                key={bed.id}
                type="button"
                onClick={() => onClearBed(bed)}
                disabled={!canClearBed(bed)}
                className="rounded-sm border border-border px-2 py-1 font-mono text-[10px] font-bold uppercase text-muted-foreground hover:border-status-open hover:text-status-open disabled:opacity-50"
              >
                {bed.label} ready
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DispositionBucket({
  category,
  dispositions,
  disabled,
}: {
  category: (typeof dispositionCategories)[number];
  dispositions: Disposition[];
  disabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <PatientDropTarget
      target={disabled ? undefined : { kind: "disposition", category: category.id }}
      className={`min-w-0 rounded-md border bg-card/70 p-2.5 ${expanded ? "col-span-3" : ""} ${dispositionTone[category.id]}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((open) => !open)}
        aria-expanded={expanded}
        className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-left"
      >
        <span className="break-words text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          {category.label}
        </span>
        <span className="font-mono text-xl font-extrabold leading-none text-foreground">
          {dispositions.length}
        </span>
      </button>
      {expanded && (
        <div className="mt-2 flex flex-col gap-1.5">
          {dispositions.length === 0 && (
            <p className="rounded-sm border border-dashed border-border px-2 py-2 text-center text-[10px] font-semibold uppercase tracking-tight text-muted-foreground">
              Drop here
            </p>
          )}
          {dispositions.map((item) => (
            <div
              key={item.id}
              className="border-t border-border pt-1.5 first:border-t-0 first:pt-0"
            >
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2">
                <span className="truncate font-mono text-sm font-bold">#{item.bib}</span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {item.time}
                </span>
              </div>
              <p className="truncate text-[10px] font-medium text-muted-foreground">
                {item.from}
                {item.complaint ? ` - ${item.complaint}` : ""}
              </p>
              {item.description && <p className="break-words text-xs">{item.description}</p>}
            </div>
          ))}
        </div>
      )}
    </PatientDropTarget>
  );
}

function nextPodId(pods: Pod[]): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  const used = new Set(pods.map((pod) => pod.id));
  return letters.find((letter) => !used.has(letter)) ?? `P${pods.length + 1}`;
}

export function TentBoard({ connected }: { connected?: ConnectedBoard } = {}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedPod, setSelectedPod] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);
  const [pods, setPods] = useState<Pod[]>(connected?.pods ?? initialPods);
  const [incomingQueue, setIncomingQueue] = useState<Incoming[]>(connected?.incoming ?? initialIncoming);
  const [dispositions, setDispositions] = useState<Disposition[]>(connected?.dispositions ?? initialDispositions);
  const [pendingDisposition, setPendingDisposition] = useState<{
    ref: PatientRef;
    bib: string;
    category: DispositionCategory;
  } | null>(null);
  const [pendingReady, setPendingReady] = useState<{ pod: Pod; bed: Bed } | null>(null);
  const [dispositionDescription, setDispositionDescription] = useState("");
  const [eventName, setEventName] = useState(connected?.eventName ?? DEFAULT_EVENT_NAME);
  const [currentClock, setCurrentClock] = useState("--:--");
  const [statusView, setStatusView] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [newName, setNewName] = useState("Pod");
  const [addingPods, setAddingPods] = useState(false);
  const [newStartNumber, setNewStartNumber] = useState("1");
  const [batchMessage, setBatchMessage] = useState("");
  const [newZone, setNewZone] = useState("");
  const [newNote, setNewNote] = useState("");
  const [newCapabilities, setNewCapabilities] = useState("");
  const [newColor, setNewColor] = useState(podColorOptions[0]);
  const [newPodCount, setNewPodCount] = useState("1");
  const [newBedCount, setNewBedCount] = useState(String(BEDS_PER_POD));
  const [addingPatient, setAddingPatient] = useState(false);
  const [intakeSequence, setIntakeSequence] = useState(0);
  const [intakeSaving, setIntakeSaving] = useState(false);
  const intakeLock = useRef(false);
  const intakeBibInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (addingPatient) intakeBibInput.current?.focus(); }, [intakeSequence, addingPatient]);
  const [newPatientBib, setNewPatientBib] = useState("");
  const [newPatientTriage, setNewPatientTriage] = useState<Triage>("untriaged");
  const [newPatientComplaintChoice, setNewPatientComplaintChoice] = useState("");
  const [newPatientOtherComplaint, setNewPatientOtherComplaint] = useState("");
  const [newPatientStatus, setNewPatientStatus] = useState("");
  const [newPatientSource, setNewPatientSource] = useState("");
  const [newPatientEta, setNewPatientEta] = useState("");
  const [newPatientAssignPod, setNewPatientAssignPod] = useState("");
  const [newPatientPlannedPod, setNewPatientPlannedPod] = useState("");
  const [duplicateBib, setDuplicateBib] = useState<string>();
  const [newPatientMessage, setNewPatientMessage] = useState("");
  const [editPatient, setEditPatient] = useState<EditPatientRef | null>(null);
  const [editPatientBib, setEditPatientBib] = useState("");
  const [editPatientTriage, setEditPatientTriage] = useState<Triage>("untriaged");
  const [editPatientComplaintChoice, setEditPatientComplaintChoice] = useState("");
  const [editPatientOtherComplaint, setEditPatientOtherComplaint] = useState("");
  const [editPatientStatus, setEditPatientStatus] = useState("");
  const [editPatientPod, setEditPatientPod] = useState("");
  const [editPatientPlannedPod, setEditPatientPlannedPod] = useState("");
  const [editPatientMessage, setEditPatientMessage] = useState("");
  const [editingPod, setEditingPod] = useState<string | null>(null);
  const [incomingExpanded, setIncomingExpanded] = useState(false);
  useEffect(() => {
    if (window.matchMedia("(max-width: 639px)").matches) setIncomingExpanded(true);
  }, []);
  const [layoutMessage, setLayoutMessage] = useState("");

  useEffect(() => {
    if (connected) {
      setPods(connected.pods);
      setIncomingQueue(connected.incoming);
      setDispositions(connected.dispositions);
      setEventName(connected.eventName);
      return;
    }
    setPods(normalizeStoredPods(loadStoredArray(PODS_STORAGE_KEY, initialPods)));
    setIncomingQueue(
      normalizeStoredIncoming(loadStoredArray(INCOMING_STORAGE_KEY, initialIncoming)),
    );
    setDispositions(
      normalizeStoredDispositions(loadStoredArray(DISPOSITION_STORAGE_KEY, initialDispositions)),
    );
    setEventName(loadStoredText(EVENT_NAME_STORAGE_KEY, DEFAULT_EVENT_NAME));
    setHydrated(true);
  }, [connected]);

  useEffect(() => {
    if (connected || !hydrated) return;
    localStorage.setItem(PODS_STORAGE_KEY, JSON.stringify(pods));
    localStorage.setItem(INCOMING_STORAGE_KEY, JSON.stringify(incomingQueue));
    localStorage.setItem(DISPOSITION_STORAGE_KEY, JSON.stringify(dispositions));
    localStorage.setItem(EVENT_NAME_STORAGE_KEY, eventName);
  }, [connected, dispositions, eventName, hydrated, incomingQueue, pods]);

  useEffect(() => {
    setCurrentClock(formatBoardTime());
    const timer = window.setInterval(() => setCurrentClock(formatBoardTime()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const totals = useMemo(() => {
    const all = pods.flatMap((pod) => pod.beds);
    const regularPods = pods.filter((pod) => !isPoolPod(pod));
    const poolPods = pods.filter(isPoolPod);
    const activePools = poolPods.filter((pod) => !pod.closed).flatMap((pod) => pod.beds);
    const activeBeds = regularPods.filter((pod) => !pod.closed).flatMap((pod) => pod.beds);
    const currentCensus = all.filter((bed) => bed.bib && !bed.reserved).length;
    const occupiedBeds = regularPods.flatMap((pod) => pod.beds).filter((bed) => bed.status === "occupied").length;

    return {
      currentCensus,
      occupiedBeds,
      occupiedPools: poolPods.flatMap((pod) => pod.beds).filter((bed) => bed.status === "occupied").length,
      openPools: activePools.filter((bed) => bed.status === "open").length,
      totalPools: activePools.length,
      open: activeBeds.filter((bed) => bed.status === "open").length,
      totalBeds: activeBeds.length,
      incoming: incomingQueue.length,
      seenToday: currentCensus + dispositions.length,
    };
  }, [dispositions.length, incomingQueue.length, pods]);

  const selected = pods.find((pod) => pod.id === selectedPod) ?? null;
  const dispositionCounts = useMemo(
    () =>
      dispositionCategories.map((category) => ({
        ...category,
        dispositions: dispositions.filter((item) => item.category === category.id),
      })),
    [dispositions],
  );

  const nextBatchNumber = (prefix: string) => {
    const beginning = `${prefix.trim().toLowerCase()} `;
    const numbers = pods.flatMap((pod) => {
      const name = pod.name.toLowerCase();
      const suffix = name.startsWith(beginning) ? name.slice(beginning.length) : "";
      return /^\d+$/.test(suffix) ? [Number(suffix)] : [];
    });
    return (
      Math.max(
        0,
        ...numbers,
        ...(prefix.trim().toLowerCase() === "pod" ? pods.map((pod) => pod.number ?? 0) : []),
      ) + 1
    );
  };

  const addPod = (keepOpen: boolean) => {
    const count = Number(newPodCount);
    const start = Number(newStartNumber);
    const beds = Number(newBedCount);
    const baseName = newName.trim();
    if (
      !baseName ||
      !Number.isInteger(count) ||
      count < 1 ||
      count > 100 ||
      !Number.isSafeInteger(start) ||
      start < 1 ||
      start + count > 1000000 ||
      !Number.isInteger(beds) ||
      beds < 1 ||
      beds > 12
    ) {
      setBatchMessage(
        "Enter a name prefix, 1-100 pods, a starting number from 1-999900, and 1-12 beds per pod.",
      );
      return;
    }
    const names = Array.from({ length: count }, (_, i) => `${baseName} ${start + i}`);
    const duplicate = names.find((name) =>
      pods.some((pod) => pod.name.trim().toLowerCase() === name.toLowerCase()),
    );
    if (duplicate) {
      setBatchMessage(`${duplicate} already exists. Choose a different starting number or prefix.`);
      return;
    }
    if (
      baseName.toLowerCase() === "pod" &&
      pods.some((pod) => (pod.number ?? 0) >= start && (pod.number ?? 0) < start + count)
    ) {
      setBatchMessage(
        "That bed-number range is already in use. Choose a different starting number.",
      );
      return;
    }
    const capabilities = parseCapabilities(newCapabilities);
    const nextPods = [...pods];

    for (let i = 0; i < count; i += 1) {
      const id = nextPodId(nextPods);
      const number =
        baseName.toLowerCase() === "pod"
          ? start + i
          : Math.max(0, ...nextPods.map((pod) => pod.number ?? 0)) + 1;
      const name = names[i]!;
      const pod = emptyPod(
        id,
        name,
        newZone.trim() || "Unassigned zone",
        newNote.trim(),
        newColor,
        number,
        Number.parseInt(newBedCount, 10),
      );
      pod.capabilities = [...capabilities];
      nextPods.push(pod);
    }

    setPods(nextPods);
    setLayoutMessage("");
    setNewStartNumber(String(start + count));
    setBatchMessage(
      `Created ${names[0]}${count > 1 ? ` through ${names[count - 1]}` : ""}: ${count * beds} beds.`,
    );
    if (!keepOpen) setAddingPods(false);
  };

  const resetPatientForm = () => {
    setNewPatientBib("");
    setNewPatientTriage("untriaged");
    setNewPatientComplaintChoice("");
    setNewPatientOtherComplaint("");
    setNewPatientStatus("");
    setNewPatientSource("");
    setNewPatientEta("");
    setNewPatientAssignPod("");
    setNewPatientPlannedPod("");
  };

  const addIncomingPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (intakeLock.current) return;
    const keepOpen = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "next";
    const finish = () => {
      resetPatientForm();
      if (keepOpen) { setIntakeSequence(n => n + 1); setNewPatientMessage("Patient added. Ready for the next patient."); }
      else setAddingPatient(false);
    };
    intakeLock.current = true; setIntakeSaving(true);
    try {

    const bib = newPatientBib.trim();
    const complaint = complaintFromSelection(newPatientComplaintChoice, newPatientOtherComplaint);
    if (!bib || (newPatientComplaintChoice === otherComplaintValue && !complaint)) return;
    setNewPatientMessage("");

    if (incomingQueue.some(p => p.bib.trim().toLowerCase() === bib.toLowerCase()) || pods.some(p => p.beds.some(b => b.bib?.trim().toLowerCase() === bib.toLowerCase()))) {
      setDuplicateBib(bib);
      return;
    }

    const patient: Incoming = {
      id: `${Date.now()}-${bib}`,
      bib,
      triage: newPatientTriage,
      complaint,
      operationalStatus: newPatientStatus.trim() || undefined,
      source: newPatientSource.trim() || undefined,
      eta: newPatientEta.trim() || undefined,
      plannedPodId: newPatientAssignPod ? "" : newPatientPlannedPod,
    };

    if (connected) {
      const target = pods.find(pod => pod.id === newPatientAssignPod && !pod.closed)?.beds.find(bed => bed.status === "open");
      if (newPatientAssignPod && !target) { setNewPatientMessage("Selected pod has no available bed. Refresh and choose again."); return; }
      if (await connected.run({ action: "save", details: patient, ...(target ? { bed: target.id } : {}) })) {
        finish();
      } else setNewPatientMessage("Save not confirmed. Close this window, refresh the board, and check before retrying.");
      return;
    }
    if (newPatientAssignPod) {
      const targetPod = pods.find((pod) => pod.id === newPatientAssignPod);
      const targetBed = targetPod?.closed
        ? undefined
        : targetPod?.beds.find((bed) => bed.status === "open");

      if (targetPod && targetBed) {
        setPods((prev) =>
          prev.map((pod) => ({
            ...pod,
            beds: pod.beds.map((bed) =>
              pod.id === targetPod.id && bed.id === targetBed.id
                ? {
                    ...bed,
                    status: "occupied",
                    bib: patient.bib,
                    since: formatBoardTime(),
                    arrivedAt: Date.now(),
                    triage: patient.triage,
                    complaint: patient.complaint,
                    operationalStatus: patient.operationalStatus,
                  }
                : bed,
            ),
          })),
        );

        finish();
        return;
      }

      setNewPatientMessage(
        "Selected pod is closed or has no open beds. Patient was left in Incoming.",
      );
    }

    setIncomingQueue((prev) => [patient, ...prev]);
    finish();
    } finally { intakeLock.current = false; setIntakeSaving(false); }
  };

  const removePod = (id: string) => {
    const pod = pods.find((item) => item.id === id);
    if (!pod) return false;

    if (pod.beds.some((bed) => bed.bib)) {
      setLayoutMessage(
        `${pod.name} contains active patients. Move or disposition them before removing this pod.`,
      );
      return false;
    }

    const confirmed = window.confirm(`Remove ${pod.name} from the layout?`);
    if (!confirmed) return false;

    setPods((prev) => prev.filter((pod) => pod.id !== id));
    if (selectedPod === id) setSelectedPod(null);
    setLayoutMessage(`${pod.name} removed from layout.`);
    return true;
  };

  const startPatientEdit = (podId: string, bed: Bed) => {
    if (!bed.bib) return;
    if (bed.reserved) {
      const actualPod = pods.find(pod => pod.beds.some(b => b.visitId === bed.visitId && !b.reserved));
      const actualBed = actualPod?.beds.find(b => b.visitId === bed.visitId && !b.reserved);
      if (!actualPod || !actualBed) return;
      podId = actualPod.id;
      bed = actualBed;
    }
    if (!bed.bib) return;
    const complaint = complaintSelectionFor(bed.complaint);
    setEditPatient({ kind: "bed", podId, bedId: bed.id });
    setEditPatientBib(bed.bib);
    setEditPatientTriage(bed.triage ?? "untriaged");
    setEditPatientComplaintChoice(complaint.choice);
    setEditPatientOtherComplaint(complaint.other);
    setEditPatientStatus(bed.operationalStatus ?? "");
    setEditPatientPod(podId);
    setEditPatientPlannedPod("");
    setEditPatientMessage("");
  };

  const startIncomingEdit = (patient: Incoming) => {
    const complaint = complaintSelectionFor(patient.complaint);
    setEditPatient({ kind: "incoming", incomingId: patient.id });
    setEditPatientBib(patient.bib);
    setEditPatientTriage(patient.triage);
    setEditPatientComplaintChoice(complaint.choice);
    setEditPatientOtherComplaint(complaint.other);
    setEditPatientStatus(patient.operationalStatus ?? "");
    setEditPatientPod("");
    setEditPatientPlannedPod(patient.plannedPodId ?? "");
    setEditPatientMessage("");
  };

  const finishPatientEdit = () => {
    setEditPatient(null);
    setEditPatientMessage("");
  };

  const cancelPatientEdit = () => {
    const original =
      editPatient?.kind === "incoming"
        ? incomingQueue.find((patient) => patient.id === editPatient.incomingId)
        : editPatient
          ? pods
              .find((pod) => pod.id === editPatient.podId)
              ?.beds.find((bed) => bed.id === editPatient.bedId)
          : undefined;
    const complaint = complaintSelectionFor(original?.complaint);
    const dirty =
      original &&
      (editPatientBib !== original.bib ||
        editPatientTriage !== (original.triage ?? "untriaged") ||
        editPatientComplaintChoice !== complaint.choice ||
        editPatientOtherComplaint !== complaint.other ||
        editPatientStatus !== (original.operationalStatus ?? "") ||
        editPatientPod !== (editPatient?.kind === "bed" ? editPatient.podId : "") ||
        (editPatient?.kind === "incoming" && editPatientPlannedPod !== ((original as Incoming).plannedPodId ?? "")));
    if (!dirty || window.confirm("Discard unsaved patient changes?")) finishPatientEdit();
  };

  const cancelNewPatient = () => {
    if (intakeLock.current) return;
    const dirty =
      newPatientBib ||
      newPatientComplaintChoice ||
      newPatientOtherComplaint ||
      newPatientStatus ||
      newPatientSource ||
      newPatientEta ||
      newPatientAssignPod ||
      newPatientPlannedPod ||
      newPatientTriage !== "untriaged";
    if (dirty && !window.confirm("Discard this new patient?")) return;
    resetPatientForm();
    setNewPatientMessage("");
    setAddingPatient(false);
  };

  const savePatientEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPatient) return;

    const updated = {
      bib: editPatientBib.trim(),
      triage: editPatientTriage,
      complaint:
        complaintFromSelection(editPatientComplaintChoice, editPatientOtherComplaint) || undefined,
      operationalStatus: editPatientStatus.trim() || undefined,
      ...(editPatient.kind === "incoming" ? { plannedPodId: editPatientPod ? "" : editPatientPlannedPod } : {}),
    };

    if (connected) {
      const moving = editPatientPod && (editPatient.kind === "incoming" || editPatientPod !== editPatient.podId);
      const currentVisit = editPatient.kind === "bed" ? pods.flatMap(p => p.beds).find(b => b.id === editPatient.bedId)?.visitId : undefined;
      const targetPod = moving ? pods.find(pod => pod.id === editPatientPod && !pod.closed) : undefined;
      const target = targetPod?.beds.find(bed => bed.reserved && bed.visitId === currentVisit) ?? targetPod?.beds.find(bed => bed.status === "open");
      if (moving && !target) { setEditPatientMessage("Selected pod has no available bed. Refresh and choose again."); return; }
      if (await connected.run({ action: "save", ref: editPatient, details: updated, ...(target ? { bed: target.id } : {}) })) finishPatientEdit();
      else setEditPatientMessage("Save not confirmed. Close this window, refresh the board, and check before retrying.");
      return;
    }
    if (editPatient.kind === "incoming") {
      const currentPatient = incomingQueue.find((patient) => patient.id === editPatient.incomingId);
      if (!currentPatient) return;

      const incomingUpdate = {
        bib: updated.bib || currentPatient.bib,
        triage: updated.triage,
        complaint: updated.complaint ?? currentPatient.complaint,
        operationalStatus: updated.operationalStatus,
      };

      if (!editPatientPod) {
        setIncomingQueue((prev) =>
          prev.map((patient) =>
            patient.id === editPatient.incomingId ? { ...patient, ...incomingUpdate } : patient,
          ),
        );
        finishPatientEdit();
        return;
      }

      const targetPod = pods.find((pod) => pod.id === editPatientPod);
      if (!targetPod) return;

      if (targetPod.closed) {
        setEditPatientMessage(`${targetPod.name} is closed to new assignments.`);
        return;
      }

      const targetBed = targetPod.beds.find((bed) => bed.status === "open");
      if (!targetBed) {
        setEditPatientMessage(`${targetPod.name} has no open beds.`);
        return;
      }

      setPods((prev) =>
        prev.map((pod) => ({
          ...pod,
          beds: pod.beds.map((bed) =>
            pod.id === targetPod.id && bed.id === targetBed.id
              ? {
                  ...bed,
                  status: "occupied",
                  bib: incomingUpdate.bib,
                  since: formatBoardTime(),
                  arrivedAt: Date.now(),
                  triage: incomingUpdate.triage,
                  complaint: incomingUpdate.complaint,
                  operationalStatus: incomingUpdate.operationalStatus,
                }
              : bed,
          ),
        })),
      );
      setIncomingQueue((prev) => prev.filter((patient) => patient.id !== editPatient.incomingId));

      finishPatientEdit();
      return;
    }

    const currentPod = pods.find((pod) => pod.id === editPatient.podId);
    const currentBed = currentPod?.beds.find((bed) => bed.id === editPatient.bedId);
    const targetPod = pods.find((pod) => pod.id === editPatientPod);
    if (!currentPod || !currentBed?.bib || !targetPod) return;

    const bedUpdate = {
      ...updated,
      bib: updated.bib || currentBed.bib,
    };

    if (editPatientPod !== editPatient.podId) {
      if (targetPod.closed) {
        setEditPatientMessage(`${targetPod.name} is closed to new assignments.`);
        return;
      }

      const targetBed = targetPod.beds.find((bed) => bed.status === "open");
      if (!targetBed) {
        setEditPatientMessage(`${targetPod.name} has no open beds.`);
        return;
      }

      setPods((prev) =>
        prev.map((pod) => ({
          ...pod,
          beds: pod.beds.map((bed) => {
            if (pod.id === editPatient.podId && bed.id === editPatient.bedId) {
              return clearBed(bed, "open");
            }
            if (pod.id === targetPod.id && bed.id === targetBed.id) {
              return {
                ...bed,
                status: "occupied",
                since: currentBed.since ?? formatBoardTime(),
                arrivedAt: currentBed.arrivedAt,
                ...bedUpdate,
              };
            }
            return bed;
          }),
        })),
      );

      finishPatientEdit();
      return;
    }

    setPods((prev) =>
      prev.map((pod) => ({
        ...pod,
        beds: pod.beds.map((bed) =>
          pod.id === editPatient.podId && bed.id === editPatient.bedId
            ? { ...bed, ...bedUpdate }
            : bed,
        ),
      })),
    );
    finishPatientEdit();
  };

  const clearPatientState = () => {
    setPods((prev) =>
      prev.map((pod) => ({
        ...pod,
        beds: pod.beds.map((bed) => clearBed(bed, "open")),
      })),
    );
    setIncomingQueue([]);
    setDispositions([]);
    setSelectedPod(null);
    setEditPatient(null);
  };

  const clearPatientData = () => {
    const confirmed = window.confirm(
      "Clear patient data? This removes active patients, incoming queue, and disposition counts. Pod layout and event name will stay.",
    );
    if (!confirmed) return;

    clearPatientState();
  };

  const clearRace = () => {
    const confirmed = window.confirm(
      "Clear this race? This removes patient data and resets the event name. Pod layout, colors, capabilities, and closed/open pod settings will stay.",
    );
    if (!confirmed) return;

    clearPatientState();
    setEventName(DEFAULT_EVENT_NAME);
  };

  const handleBedDrop = (targetPodId: string, targetBedId: string, ref: PatientRef) => {
    if (connected) { void connected.run({ action: "move", ref, bed: targetBedId }); return; }
    const targetPod = pods.find((pod) => pod.id === targetPodId);
    const targetBed = targetPod?.beds.find((bed) => bed.id === targetBedId);
    if (!targetPod || targetPod.closed || targetBed?.status !== "open") return;

    if (ref.kind === "incoming") {
      const patient = incomingQueue.find((item) => item.id === ref.incomingId);
      if (!patient) return;

      setPods((prev) =>
        prev.map((pod) => ({
          ...pod,
          beds: pod.beds.map((bed) =>
            pod.id === targetPodId && bed.id === targetBedId
              ? {
                  ...bed,
                  status: "occupied",
                  bib: patient.bib,
                  since: formatBoardTime(),
                  arrivedAt: Date.now(),
                  triage: patient.triage,
                  complaint: patient.complaint,
                  operationalStatus: patient.operationalStatus,
                }
              : bed,
          ),
        })),
      );
      setIncomingQueue((prev) => prev.filter((item) => item.id !== ref.incomingId));

      return;
    }

    if (ref.podId === targetPodId && ref.bedId === targetBedId) return;

    const sourcePod = pods.find((pod) => pod.id === ref.podId);
    const sourceBed = sourcePod?.beds.find((bed) => bed.id === ref.bedId);
    if (!sourcePod || !sourceBed?.bib) return;

    setPods((prev) =>
      prev.map((pod) => ({
        ...pod,
        beds: pod.beds.map((bed) => {
          if (pod.id === ref.podId && bed.id === ref.bedId) {
            return clearBed(bed, "open");
          }
          if (pod.id === targetPodId && bed.id === targetBedId) {
            return {
              ...bed,
              status: "occupied",
              bib: sourceBed.bib,
              since: sourceBed.since,
              arrivedAt: sourceBed.arrivedAt,
              triage: sourceBed.triage,
              complaint: sourceBed.complaint,
              operationalStatus: sourceBed.operationalStatus,
            };
          }
          return bed;
        }),
      })),
    );
  };

  const handleDispositionDrop = (
    category: DispositionCategory,
    ref: PatientRef,
    description?: string,
  ) => {
    if (connected) { void connected.run({ action: "disposition", ref, category, description }); return; }
    if (ref.kind === "incoming") {
      const patient = incomingQueue.find((item) => item.id === ref.incomingId);
      if (!patient) return;

      setDispositions((prev) => [
        dispositionRecord(
          category,
          patientFromIncoming(patient),
          patient.source ?? "Incoming",
          description,
        ),
        ...prev,
      ]);
      setIncomingQueue((prev) => prev.filter((item) => item.id !== ref.incomingId));
      return;
    }

    const sourcePod = pods.find((pod) => pod.id === ref.podId);
    const sourceBed = sourcePod?.beds.find((bed) => bed.id === ref.bedId);
    if (!sourcePod || !sourceBed?.bib) return;

    setDispositions((prev) => [
      dispositionRecord(
        category,
        patientFromBed(sourceBed),
        `${sourcePod.name} ${sourceBed.label}`,
        description,
      ),
      ...prev,
    ]);
    setPods((prev) =>
      prev.map((pod) => ({
        ...pod,
        beds: pod.beds.map((bed) =>
          pod.id === ref.podId && bed.id === ref.bedId ? clearBed(bed, "cleaning") : bed,
        ),
      })),
    );
  };

  const canReadyBed = (bed: Bed) => !setup && !connected?.readOnly && isCleaningBed(bed) && (!connected || !!bed.turnoverId);

  const clearTurnoverBed = (podId: string, requested: Bed) => {
    if (!canReadyBed(requested)) return;
    if (connected) {
      // Confirm the exact turnover that was displayed when the operator tapped the bed.
      if (requested.turnoverId) void connected.run({ action: "ready", bed: requested.id, turnoverId: requested.turnoverId });
      return;
    }
    setPods((prev) =>
      prev.map((pod) => ({
        ...pod,
        beds: pod.beds.map((bed) =>
          pod.id === podId && bed.id === requested.id && isCleaningBed(bed) ? clearBed(bed, "open") : bed,
        ),
      })),
    );
  };

  const plannedPodField = (value: string, change: (value: string) => void) => (
    <label className="flex flex-col gap-1">
      Preassign Pod (Incoming)
      <select value={value} onChange={event => change(event.target.value)} className="min-h-11 rounded-sm border border-border bg-background px-2">
        <option value="">No planned pod</option>
        {pods.filter(pod => !isPoolPod(pod)).map(pod => <option key={pod.id} value={pod.id} disabled={pod.closed}>{pod.name}{pod.closed ? " (closed)" : ""}</option>)}
      </select>
      <span className="text-xs text-muted-foreground">Plans a destination only. No bed is reserved and no medical timer starts.</span>
    </label>
  );
  const intakeRaceNumber = newPatientBib.trim().toLowerCase();
  const intakeExistingIncoming = intakeRaceNumber ? incomingQueue.find(patient => patient.bib.trim().toLowerCase() === intakeRaceNumber) : undefined;
  const intakeExistingPod = intakeRaceNumber ? pods.find(pod => pod.beds.some(bed => !bed.reserved && bed.bib?.trim().toLowerCase() === intakeRaceNumber)) : undefined;
  const intakeExistingBed = intakeExistingPod?.beds.find(bed => !bed.reserved && bed.bib?.trim().toLowerCase() === intakeRaceNumber);
  const duplicateIncoming = incomingQueue.find(patient => connected?.duplicateVisitId ? patient.id === connected.duplicateVisitId : !!duplicateBib && patient.bib.trim().toLowerCase() === duplicateBib.toLowerCase());
  const duplicatePod = pods.find(pod => pod.beds.some(bed => !bed.reserved && (connected?.duplicateVisitId ? bed.visitId === connected.duplicateVisitId : !!duplicateBib && bed.bib?.trim().toLowerCase() === duplicateBib.toLowerCase())));
  const duplicateBed = duplicatePod?.beds.find(bed => !bed.reserved && (connected?.duplicateVisitId ? bed.visitId === connected.duplicateVisitId : !!duplicateBib && bed.bib?.trim().toLowerCase() === duplicateBib.toLowerCase()));
  const dismissDuplicate = () => { setDuplicateBib(undefined); connected?.dismissDuplicate?.(); setNewPatientMessage(""); setEditPatientMessage(""); };

  const summary = [
    { label: "Current time", value: currentClock, tone: "text-signal" },
    { label: "Current census", value: totals.currentCensus, tone: "text-foreground" },
    { label: "Occupied beds", value: totals.occupiedBeds, tone: "text-status-occupied" },
    { label: "Open beds", value: `${totals.open} / ${totals.totalBeds}`, tone: "text-status-open" },
    { label: "Occupied pools", value: totals.occupiedPools, tone: "text-status-occupied" },
    { label: "Open pools", value: `${totals.openPools} / ${totals.totalPools}`, tone: "text-status-open" },
    { label: "Incoming", value: incomingQueue.length, tone: "text-signal" },
    { label: "Seen today", value: totals.seenToday, tone: "text-foreground" },
  ];

  if (statusView)
    return (
      <StatusBoard
        pods={pods}
        eventName={eventName}
        incomingCount={incomingQueue.length}
        incomingByPod={Object.fromEntries(pods.map(pod => [pod.id, incomingQueue.filter(patient => patient.plannedPodId === pod.id).length]))}
        metrics={{ census: totals.currentCensus, seen: totals.seenToday, discharged: dispositions.filter(d => d.category === "discharged").length, ems: dispositions.filter(d => d.category === "ems").length, other: dispositions.filter(d => d.category === "other").length }}
        bedTone={bedTileTone}
        onClose={() => setStatusView(false)}
      />
    );

  return (
    <FrequentComplaintsContext.Provider value={connected?.frequentComplaints ?? []}>
    <ComplaintOptionsContext.Provider value={connected?.complaints ? [...connected.complaints, otherComplaintValue] : complaintOptions}>
    <DispositionActionContext.Provider
      value={(ref, bib, category) => {
        setDispositionDescription("");
        setPendingDisposition({ ref, bib, category });
      }}
    >
      <PatientMovement
        onMove={(source, target) => {
          if (
            setup ||
            selectedPod ||
            editPatient ||
            editingPod ||
            addingPatient ||
            pendingDisposition
          )
            return;
          if (target.kind === "bed") handleBedDrop(target.podId, target.bedId, source);
          else if (target.category === "other") {
            const bib =
              source.kind === "incoming"
                ? incomingQueue.find((patient) => patient.id === source.incomingId)?.bib
                : pods
                    .find((pod) => pod.id === source.podId)
                    ?.beds.find((bed) => bed.id === source.bedId)?.bib;
            if (bib) {
              setDispositionDescription("");
              setPendingDisposition({ ref: source, bib, category: "other" });
            }
          } else handleDispositionDrop(target.category, source);
        }}
      >
        <div className="tent-board flex min-h-screen flex-col gap-3 bg-background p-2 font-sans text-foreground sm:p-3 lg:p-4">
          <header className="grid grid-cols-1 items-center gap-2 border-b border-border bg-card px-3 py-2 xl:grid-cols-[minmax(0,1fr)_auto]">
            <div className="flex min-w-0 flex-wrap items-center gap-x-8 gap-y-2">
              <div className="min-w-0 max-w-full">
                <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  TriageDesk - Charge Board
                </div>
                {connected ? <h1 className="whitespace-normal text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{eventName}</h1> : <input
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  className="w-full min-w-0 rounded-sm border border-transparent bg-transparent px-0 py-0 text-lg font-semibold tracking-tight outline-none hover:border-border focus:border-signal"
                />}
              </div>
              <div className="grid w-full grid-cols-3 gap-x-3 gap-y-2 font-mono sm:flex sm:w-auto sm:flex-wrap sm:gap-5">
                {summary.map((item) => (
                  <div key={item.label}>
                    <div className="text-[9px] font-bold uppercase tracking-widest text-muted-foreground">
                      {item.label}
                    </div>
                    <div className={`text-lg sm:text-3xl font-extrabold leading-none ${item.tone}`}>
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2 xl:justify-end">
              {!connected && <button
                type="button"
                onClick={() => setStatusView(true)}
                className="flex min-h-11 items-center gap-2 rounded-sm border border-border px-3 text-sm"
              >
                <Monitor size={16} /> Status Board
              </button>}
              <button
                type="button"
                onClick={() => setAddingPatient(true)}
                disabled={connected?.readOnly}
                className="min-h-11 rounded-sm bg-signal px-3 text-sm font-bold text-background"
              >
                New Patient
              </button>
              {connected ? <>
                <button type="button" className="flex min-h-11 items-center gap-2 rounded border px-3" onClick={() => setMenuOpen(true)}><Menu size={18} />Menu</button>
                <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
                  <DialogContent edgePositioned className="race-menu">
                    <DialogTitle>Race menu</DialogTitle>
                    <DialogDescription>Display, setup, and team controls</DialogDescription><h3 className="menu-section-title">Board &amp; display</h3>
                    <button type="button" className="flex min-h-11 items-center gap-2 rounded border px-3" onClick={() => { setMenuOpen(false); setStatusView(true); }}><Monitor size={18} />Status Board</button>
                    {connected.settings(() => setMenuOpen(false))}
                  </DialogContent>
                </Dialog>
              </> : <details className="relative">
                <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm border px-3 text-sm">
                  <Settings size={16} />
                  Board settings
                </summary>
                <div className="absolute right-0 top-full z-20 flex w-56 flex-col gap-2 rounded-md border bg-card p-3 shadow-xl">
                  <button
                    type="button"
                    onClick={(event) => {
                      setSetup((enabled) => !enabled);
                      const menu = event.currentTarget.closest("details");
                      if (menu) menu.open = false;
                    }}
                    className={`rounded-sm border px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest transition-colors ${
                      setup
                        ? "border-signal bg-signal text-background"
                        : "border-signal bg-signal px-3 py-1.5 text-background hover:opacity-90"
                    }`}
                  >
                    {setup ? "Done" : "Edit layout"}
                  </button>
                  <button
                    type="button"
                    onClick={clearPatientData}
                    className="rounded-sm border border-status-occupied px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-status-occupied hover:bg-status-occupied hover:text-background"
                  >
                    Clear patient data
                  </button>
                  {/* Enable only with explicit confirmation and verified aggregate-report storage before any data removal. */}
                  <button
                    type="button"
                    disabled
                    title="Not available yet"
                    className="min-h-11 cursor-not-allowed rounded-sm border px-3 py-1.5 text-sm font-bold text-muted-foreground opacity-60"
                  >
                    End Race
                  </button>
                  <button
                    type="button"
                    onClick={clearRace}
                    className="rounded-sm border border-status-critical px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-status-critical hover:bg-status-critical hover:text-foreground"
                  >
                    Clear race
                  </button>
                </div>
              </details>}
              <div className="hidden flex-wrap gap-3 sm:flex xl:justify-end">
                {(["open", "cleaning"] as BedStatus[]).map((status) => (
                  <div key={status} className="flex items-center gap-1.5">
                    <span className={`size-3 rounded-sm border ${statusTile[status]}`} />
                    <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                      {statusLabel[status]}
                    </span>
                  </div>
                ))}
                {triageOptions.map((triage) => (
                  <div key={triage} className="flex items-center gap-1.5">
                    <span className={`size-3 rounded-sm border ${triageBedTile[triage]}`} />
                    <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                      {triageLabel[triage]}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </header>

          <main className="working-board-layout">
            <aside className="working-incoming flex min-w-0 flex-col gap-2 border-t border-border py-2">
              <button
                type="button"
                onClick={() => setIncomingExpanded((open) => !open)}
                aria-expanded={incomingExpanded}
                className="flex min-h-11 items-center justify-between border-b border-border text-left text-sm font-bold"
              >
                <span>Incoming ({incomingQueue.length})</span>
                <span className="incoming-toggle-icon">{incomingExpanded ? "−" : "+"}</span>
              </button>
              {newPatientMessage && (
                <p className="rounded-sm border border-signal/60 bg-signal/10 px-2 py-1 text-[11px] font-semibold text-foreground">
                  {newPatientMessage}
                </p>
              )}
              <Dialog
                open={addingPatient}
                onOpenChange={(open) => {
                  if (!open) cancelNewPatient();
                }}
              >
                <DialogContent edgePositioned className="board-modal patient-dialog">
                  <div className="patient-dialog-heading"><span className="dialog-eyebrow">Patient coordination</span><DialogTitle>New Patient</DialogTitle></div>
                  <DialogDescription className="patient-dialog-description">
                    Patient arrival and assignment
                  </DialogDescription>
                  {newPatientMessage && <p role="status" className="px-5 py-2 text-sm">{newPatientMessage}</p>}
                  <form key={intakeSequence} onSubmit={addIncomingPatient} className="editor-form patient-form">
                    <fieldset disabled={intakeSaving} className="patient-form-scroll"><fieldset className="patient-form-section"><legend>Patient details</legend><label>
                      Race #
                      <input
                        ref={intakeBibInput}
                        value={newPatientBib}
                        onChange={(e) => setNewPatientBib(e.target.value)}
                        placeholder="Race #"
                        className="min-w-0 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                        required
                      />
                    </label>
                    {(intakeExistingIncoming || intakeExistingBed) && <div role="status" className="rounded-lg border border-signal/60 bg-signal/10 p-3 text-sm">
                      <p className="font-semibold">Race # {newPatientBib.trim()} is already on the board.</p>
                      <p className="mt-1 text-muted-foreground">{intakeExistingIncoming ? "Currently in Incoming." : `Currently in ${intakeExistingPod?.name}, bed ${intakeExistingBed?.label}.`}</p>
                      <button type="button" className="mt-3 min-h-11 w-full rounded-lg bg-signal px-3 font-semibold text-background" onClick={() => {
                        setAddingPatient(false);
                        resetPatientForm();
                        setNewPatientMessage("");
                        if (intakeExistingIncoming) startIncomingEdit(intakeExistingIncoming);
                        else if (intakeExistingPod && intakeExistingBed) startPatientEdit(intakeExistingPod.id, intakeExistingBed);
                      }}>Open existing patient</button>
                    </div>}
                    <ComplaintField
                      choice={newPatientComplaintChoice}
                      other={newPatientOtherComplaint}
                      onChoiceChange={setNewPatientComplaintChoice}
                      onOtherChange={setNewPatientOtherComplaint}
                    />
                    </fieldset><fieldset className="patient-form-section"><legend>Placement</legend>{connected && !newPatientAssignPod && plannedPodField(newPatientPlannedPod, setNewPatientPlannedPod)}<label>
                      Assign Pod
                      <select
                        value={newPatientAssignPod}
                        onChange={(e) => setNewPatientAssignPod(e.target.value)}
                        className="mt-1 w-full rounded-sm border border-border bg-background px-2 py-1.5 text-xs font-semibold outline-none focus:border-signal"
                      >
                        <option value="">Incoming queue</option>
                        {pods.map((pod) => {
                          const open = pod.closed
                            ? 0
                            : pod.beds.filter((bed) => bed.status === "open").length;
                          return (
                            <option key={pod.id} value={pod.id} disabled={pod.closed || open === 0}>
                              {pod.name} {pod.closed ? "(closed)" : `(${open} open)`}
                            </option>
                          );
                        })}
                      </select>
                    </label>

                    </fieldset><fieldset className="patient-form-section"><legend>Triage</legend><label>
                      Triage
                      <select
                        value={newPatientTriage}
                        onChange={(e) => setNewPatientTriage(e.target.value as Triage)}
                        aria-label="Triage"
                        className="min-w-0 rounded-sm border border-border bg-background px-2 py-1.5 text-xs font-semibold outline-none focus:border-signal"
                      >
                        {triageOptions.map((triage) => (
                          <option key={triage} value={triage}>
                            {triageLabel[triage]}
                          </option>
                        ))}
                      </select>
                    </label>
                    </fieldset><details className="patient-extra-details"><summary>Additional details <span>Notes, source &amp; ETA</span></summary><div className="grid gap-3 pt-3"><label>
                      Notes
                      <input
                        value={newPatientStatus}
                        onChange={(e) => setNewPatientStatus(e.target.value)}
                        placeholder="Notes"
                        className="rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                      />
                    </label>
                    <label>
                      Source
                      <input
                        value={newPatientSource}
                        onChange={(e) => setNewPatientSource(e.target.value)}
                        placeholder="Source"
                        className="min-w-0 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                      />
                    </label>
                    <label>
                      ETA
                      <input
                        value={newPatientEta}
                        onChange={(e) => setNewPatientEta(e.target.value)}
                        placeholder="ETA"
                        className="rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                      />
                    </label>
                    </div></details></fieldset><div className="patient-form-actions intake-actions">
                      <button
                        type="submit"
                        disabled={intakeSaving}
                        className="patient-secondary-action intake-add"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        disabled={intakeSaving}
                        onClick={cancelNewPatient}
                        className="patient-secondary-action"
                      >
                        Cancel
                      </button>
                      <button type="submit" value="next" disabled={intakeSaving} className="patient-primary-action">{intakeSaving ? "Saving…" : "Add & Next"}</button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
              <div className={`incoming-cards flex-col gap-2 ${incomingExpanded ? "flex" : "hidden"}`}>
                {incomingQueue.length === 0 && (
                  <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                    Incoming queue clear
                  </p>
                )}
                {incomingQueue.map((patient) => (
                  <IncomingCard
                    key={patient.id}
                    patient={patient}
                    disabled={setup}
                    onEdit={() => startIncomingEdit(patient)}
                    plannedPod={pods.find(pod => pod.id === patient.plannedPodId)}
                    onArrive={connected && !connected.readOnly ? () => {
                      const pod = pods.find(pod => pod.id === patient.plannedPodId && !pod.closed);
                      const bed = pod?.beds.find(bed => bed.status === "open");
                      if (pod && bed) handleBedDrop(pod.id, bed.id, { kind: "incoming", incomingId: patient.id });
                    } : undefined}
                  />
                ))}
              </div>
            </aside>

            <section className="working-pods flex min-w-0 flex-col gap-3">
              {setup && (
                <div>
                  <button
                    type="button"
                    className="min-h-11 rounded-sm bg-signal px-4 font-semibold text-background"
                    onClick={() => {
                      setNewStartNumber(String(nextBatchNumber(newName)));
                      setBatchMessage("");
                      setAddingPods(true);
                    }}
                  >
                    Add Pods
                  </button>
                  {layoutMessage && (
                    <p role="status" className="mt-2 text-sm">
                      {layoutMessage}
                    </p>
                  )}
                </div>
              )}
              {setup && addingPods && (
                <Dialog open onOpenChange={setAddingPods}>
                  <DialogContent className="board-modal">
                    <DialogTitle>Add Pods</DialogTitle>
                    <DialogDescription>
                      {newName.trim() || "Pod"} {newStartNumber || "?"} -{" "}
                      {Number(newStartNumber) + Number(newPodCount) - 1} · {newBedCount} beds each ·{" "}
                      {Number(newPodCount) * Number(newBedCount)} beds total
                    </DialogDescription>
                    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 [&_label]:flex [&_label]:min-w-0 [&_label]:flex-col [&_label]:gap-1 [&_label]:text-sm [&_input]:min-h-11 [&_input]:w-full">
                      <label>
                        Name prefix
                        <input
                          value={newName}
                          onChange={(e) => {
                            setNewName(e.target.value);
                            setNewStartNumber(String(nextBatchNumber(e.target.value)));
                            setBatchMessage("");
                          }}
                          placeholder="Pod or Pool"
                          className="min-w-0 flex-1 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                        />
                      </label>
                      <label>
                        Starting number
                        <input
                          type="number"
                          min={1}
                          max={999900}
                          value={newStartNumber}
                          onChange={(e) => setNewStartNumber(e.target.value)}
                          className="rounded-sm border border-border bg-background px-2"
                        />
                      </label>
                      <label>
                        Zone / location
                        <input
                          value={newZone}
                          onChange={(e) => setNewZone(e.target.value)}
                          placeholder="Zone / location"
                          className="w-44 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                        />
                      </label>
                      <label>
                        Pod note
                        <input
                          value={newNote}
                          onChange={(e) => setNewNote(e.target.value)}
                          placeholder="Operational note"
                          className="w-48 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                        />
                      </label>
                      <label>
                        Shared capabilities
                        <input
                          value={newCapabilities}
                          onChange={(e) => setNewCapabilities(e.target.value)}
                          placeholder="Cooling, IV Access, ALS"
                          className="w-48 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                        />
                      </label>
                      <label>
                        Number of pods
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={newPodCount}
                          onChange={(e) => setNewPodCount(e.target.value)}
                          aria-label="Number of pods"
                          className="w-20 rounded-sm border border-border bg-background px-2 py-1.5 text-xs font-semibold outline-none focus:border-signal"
                        />
                      </label>
                      <div className="min-w-0">
                        <label>
                          Pod color
                          <input
                            type="color"
                            value={newColor}
                            onChange={(e) => setNewColor(e.target.value)}
                            title="Pod color"
                            className="size-8 rounded-sm border border-border bg-background p-1"
                          />
                        </label>
                        <PodColorPresets value={newColor} onChange={setNewColor} />
                      </div>
                      <label className="flex items-center gap-2 text-xs">
                        Beds per pod
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={newBedCount}
                          onChange={(e) => setNewBedCount(e.target.value)}
                          className="min-h-11 w-16 rounded-sm border border-border bg-background px-2"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAddingPods(false)}
                        className="min-h-11 rounded-sm border border-border px-3"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => addPod(true)}
                        className="min-h-11 rounded-sm border border-signal px-3 text-sm"
                      >
                        Create & Add Another Batch
                      </button>
                      <button
                        type="button"
                        onClick={() => addPod(false)}
                        className="min-h-11 rounded-sm border border-signal bg-signal px-3 py-1.5 text-sm font-bold text-background hover:opacity-90"
                      >
                        Create Batch
                      </button>
                    </div>
                    {batchMessage && (
                      <p role="status" className="text-sm">
                        {batchMessage}
                      </p>
                    )}
                  </DialogContent>
                </Dialog>
              )}
              <div className="pod-grid grid min-w-0 gap-2">
                {pods.map((pod) => (
                  <PodCard
                    layoutLocked={Boolean(connected) && !connected?.onEditPod}
                    readOnly={connected?.readOnly ?? false}
                    key={pod.id}
                    pod={pod}
                    incomingCount={incomingQueue.filter(patient => patient.plannedPodId === pod.id).length}
                    selected={selectedPod === pod.id}
                    setup={setup}
                    onSelect={() => setSelectedPod(selectedPod === pod.id ? null : pod.id)}
                    onEdit={() => connected ? connected.onEditPod?.(pod.id) : setEditingPod(pod.id)}
                    onEditPatient={startPatientEdit}
                    readyAction={(bed) => canReadyBed(bed) ? () => setPendingReady({ pod, bed }) : undefined}
                  />
                ))}
              </div>
              {editingPod && pods.find((pod) => pod.id === editingPod) && (
                <PodEditor
                  key={editingPod}
                  pod={pods.find((pod) => pod.id === editingPod)!}
                  onClose={() => setEditingPod(null)}
                  onRemove={() => removePod(editingPod)}
                  onSave={(draft) => {
                    setPods((previous) =>
                      previous.map((pod) =>
                        pod.id === draft.id ? { ...draft, beds: pod.beds } : pod,
                      ),
                    );
                    setEditingPod(null);
                  }}
                />
              )}
              <Dialog
                open={!!editPatient}
                onOpenChange={(open) => {
                  if (!open) cancelPatientEdit();
                }}
              >
                <DialogContent edgePositioned className="board-modal patient-dialog">
                  <div className="patient-dialog-heading"><span className="dialog-eyebrow">Patient coordination</span><DialogTitle>Edit Patient</DialogTitle></div>
                  <DialogDescription className="patient-dialog-description">
                    Patient information and pod assignment
                  </DialogDescription>
                  {editPatient && (
                    <form onSubmit={savePatientEdit} className="editor-form patient-form">
                      <div className="patient-form-scroll"><fieldset className="patient-form-section"><legend>Patient details</legend><label>
                        Race #
                        <input
                          value={editPatientBib}
                          onChange={(e) => setEditPatientBib(e.target.value)}
                          placeholder="Race #"
                          className="min-w-0 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                          required
                        />
                      </label>

                      <ComplaintField
                        choice={editPatientComplaintChoice}
                        other={editPatientOtherComplaint}
                        onChoiceChange={setEditPatientComplaintChoice}
                        onOtherChange={setEditPatientOtherComplaint}
                      />

                      </fieldset><fieldset className="patient-form-section"><legend>Placement</legend>{connected && editPatient.kind === "incoming" && !editPatientPod && plannedPodField(editPatientPlannedPod, setEditPatientPlannedPod)}<label>
                      Assign Pod
                        <select
                          value={editPatientPod}
                          onChange={(e) => setEditPatientPod(e.target.value)}
                          aria-label="Move to pod"
                          className="rounded-sm border border-border bg-background px-2 py-1.5 text-xs font-semibold outline-none focus:border-signal"
                        >
                          {editPatient.kind === "incoming" && (
                            <option value="">Incoming queue</option>
                          )}
                          {pods.map((pod) => {
                            const open = pod.closed
                              ? 0
                              : pod.beds.filter((bed) => bed.status === "open" || (bed.reserved && editPatient.kind === "bed" && bed.visitId === pods.flatMap(p => p.beds).find(b => b.id === editPatient.bedId)?.visitId)).length;
                            const current =
                              editPatient.kind === "bed" && editPatient.podId === pod.id;
                            return (
                              <option
                                key={pod.id}
                                value={pod.id}
                                disabled={!current && (pod.closed || open === 0)}
                              >
                                {pod.name}{" "}
                                {current ? "(current)" : pod.closed ? "(closed)" : `(${open} open)`}
                              </option>
                            );
                          })}
                        </select>
                      </label>

                      </fieldset><fieldset className="patient-form-section"><legend>Triage &amp; notes</legend><label>
                        Triage
                        <select
                          value={editPatientTriage}
                          onChange={(e) => setEditPatientTriage(e.target.value as Triage)}
                          aria-label="Triage"
                          className="rounded-sm border border-border bg-background px-2 py-1.5 text-xs font-semibold outline-none focus:border-signal"
                        >
                          {triageOptions.map((triage) => (
                            <option key={triage} value={triage}>
                              {triageLabel[triage]}
                            </option>
                          ))}
                        </select>
                      </label><label>
                        Notes
                        <input
                          value={editPatientStatus}
                          onChange={(e) => setEditPatientStatus(e.target.value)}
                          placeholder="Notes"
                          className="min-w-0 rounded-sm border border-border bg-background px-2 py-1.5 text-xs outline-none placeholder:text-muted-foreground focus:border-signal"
                        />
                      </label></fieldset></div><div className="patient-form-actions">
                        <button
                          type="submit"
                          className="patient-primary-action"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={cancelPatientEdit}
                          className="patient-secondary-action"
                        >
                          Cancel
                        </button>
                      </div>
                      {editPatientMessage && (
                        <p className="rounded-sm border border-signal/60 bg-signal/10 px-2 py-1.5 text-[11px] font-semibold text-foreground">
                          {editPatientMessage}
                        </p>
                      )}
                    </form>
                  )}
                </DialogContent>
              </Dialog>
              {selected && !setup && !editPatient && !editingPod && !pendingDisposition ? (
                <PodDetail
                  pod={selected}
                  onClose={() => setSelectedPod(null)}
                  onClearBed={(bed) => clearTurnoverBed(selected.id, bed)}
                  canClearBed={canReadyBed}
                  onEditPatient={startPatientEdit}
                />
              ) : null}
            </section>

            <aside className="working-dispositions grid min-w-0 grid-cols-3 content-start gap-2 border-t border-border py-2">
              <h2 className="col-span-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                Disposition
              </h2>
              {dispositionCounts.map((category) => (
                <DispositionBucket
                  key={category.id}
                  category={category}
                  dispositions={category.dispositions}
                  disabled={setup}
                />
              ))}
            </aside>
          </main>
        </div>
        {pendingReady && (
          <AlertDialog open onOpenChange={(open) => { if (!open) setPendingReady(null); }}>
            <AlertDialogContent className="board-modal max-w-sm">
              <AlertDialogTitle>Mark bed ready?</AlertDialogTitle>
              <AlertDialogDescription>
                {pendingReady.pod.name}, bed {pendingReady.bed.label}. Confirm that cleaning is complete.
                {pendingReady.pod.closed ? " The pod will remain closed to new assignments." : " The bed will be available for the next patient."}
              </AlertDialogDescription>
              <div className="flex flex-wrap justify-end gap-2">
                <AlertDialogCancel className="mt-0 min-h-11">Cancel</AlertDialogCancel>
                <AlertDialogAction className="min-h-11 bg-signal text-background" onClick={() => {
                  clearTurnoverBed(pendingReady.pod.id, pendingReady.bed);
                  setPendingReady(null);
                }}>Mark ready</AlertDialogAction>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        )}
        {pendingDisposition && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) setPendingDisposition(null);
            }}
          >
            <DialogContent className="board-modal">
              <DialogTitle>Confirm disposition</DialogTitle>
              <DialogDescription>
                Race #{pendingDisposition.bib}:{" "}
                {
                  dispositionCategories.find(
                    (category) => category.id === pendingDisposition.category,
                  )?.label
                }
                .
                {pendingDisposition.ref.kind === "bed"
                  ? " The bed will be marked Cleaning."
                  : " The patient will leave Incoming."}
              </DialogDescription>
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (pendingDisposition.category === "other" && !dispositionDescription.trim())
                    return;
                  handleDispositionDrop(
                    pendingDisposition.category,
                    pendingDisposition.ref,
                    pendingDisposition.category === "other"
                      ? dispositionDescription.trim()
                      : undefined,
                  );
                  setPendingDisposition(null);
                }}
              >
                {pendingDisposition.category === "other" && (
                  <label className="flex flex-col gap-2 text-sm">
                    Other disposition description
                    <textarea
                      autoFocus
                      required
                      value={dispositionDescription}
                      onChange={(event) => setDispositionDescription(event.target.value)}
                      className="min-h-24 w-full rounded-sm border border-border bg-background p-2"
                    />
                  </label>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="min-h-11 rounded-sm border border-border px-3"
                    onClick={() => setPendingDisposition(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      pendingDisposition.category === "other" && !dispositionDescription.trim()
                    }
                    className="min-h-11 rounded-sm bg-signal px-3 font-semibold text-background disabled:opacity-50"
                  >
                    Confirm disposition
                  </button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        )}
        <Dialog open={!!duplicateBib || !!connected?.duplicateVisitId} onOpenChange={open => { if (!open) dismissDuplicate(); }}>
          <DialogContent>
            <DialogTitle>Patient already on board</DialogTitle>
            <DialogDescription>
              This race number already belongs to an active patient{duplicateIncoming ? " in Incoming" : duplicateBed ? ` in ${duplicatePod?.name}, bed ${duplicateBed.label}` : ""}. A second entry was not saved. Open the existing patient to update or assign them.
            </DialogDescription>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="min-h-11 rounded-sm border border-border px-3" onClick={dismissDuplicate}>Back to form</button>
              {(duplicateIncoming || duplicateBed) && <button type="button" className="min-h-11 rounded-sm bg-signal px-3 font-semibold text-background" onClick={() => {
                setAddingPatient(false);
                resetPatientForm();
                dismissDuplicate();
                if (duplicateIncoming) startIncomingEdit(duplicateIncoming);
                else if (duplicatePod && duplicateBed) startPatientEdit(duplicatePod.id, duplicateBed);
              }}>Open existing patient</button>}
            </div>
          </DialogContent>
        </Dialog>
      </PatientMovement>
    </DispositionActionContext.Provider>
    </ComplaintOptionsContext.Provider>
    </FrequentComplaintsContext.Provider>
  );
}

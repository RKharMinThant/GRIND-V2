import { useEffect, useRef, useState } from 'react'
import { AddLiftSheet } from './session/AddLiftSheet'
import { CountStepper } from './session/Stepper'
import { Sheet, SheetCancel, SheetHeader } from './Sheet'
import { isAutoId, MAX_TEMPLATE_NAME, moveTemplateItem, newTemplateDraft, removeTemplateItem, addTemplateItem, templateFocuses, templateLifts } from '../lib/templates'
import { serializeFocusAreas, type TrackedLift, type WorkoutTemplate, type WorkoutTemplateItem } from '../types/database'

type Props = {
  open: boolean
  templates: WorkoutTemplate[]
  lifts: TrackedLift[]
  userId: string
  /** The templates table is not available yet: edits last until the app closes */
  memoryOnly: boolean
  onStart: (t: WorkoutTemplate) => void
  onSave: (t: WorkoutTemplate) => Promise<WorkoutTemplate>
  onDelete: (id: string) => Promise<void>
  onClose: () => void
  /** Open straight into the editor (preview) */
  initialEditing?: WorkoutTemplate | null
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" className="session-icon-btn" aria-label={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  )
}

/** Create or edit one template: name, lifts in order, sets and reps. */
function TemplateEditor({
  template,
  lifts,
  isNew,
  onSave,
  onDelete,
  onClose,
}: {
  template: WorkoutTemplate | null
  lifts: TrackedLift[]
  isNew: boolean
  onSave: (t: WorkoutTemplate) => Promise<void>
  onDelete?: () => Promise<void>
  onClose: () => void
}) {
  const open = template != null
  // The parent clears `template` as the sheet closes; keep what it had while it slides away
  const heldRef = useRef(template)
  if (template) heldRef.current = template
  const held = heldRef.current
  const [name, setName] = useState('')
  const [items, setItems] = useState<WorkoutTemplateItem[]>([])
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!template) return
    setName(template.name)
    setItems(template.items)
    setError(null)
    setBusy(false)
    // Reset only when a different template opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template?.id])

  const base = held
  const titleId = 'template-edit-title'
  const changed = base ? name !== base.name || JSON.stringify(items) !== JSON.stringify(base.items) : false

  async function save() {
    if (!base) return
    if (!name.trim()) {
      setError('Give the template a name')
      return
    }
    if (!items.length) {
      setError('Add at least one lift')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const focus = base.focus_areas ?? serializeFocusAreas(templateFocuses({ ...base, items }, lifts))
      await onSave({ ...base, name: name.trim(), items, focus_areas: focus })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the template')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!onDelete || !window.confirm(`Delete ${base?.name || 'this template'}? Logged sessions stay.`)) return
    setBusy(true)
    try {
      await onDelete()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the template')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        dismissible={!busy && !changed}
        labelledBy={titleId}
        header={
          <SheetHeader
            title={isNew ? 'New template' : 'Edit template'}
            titleId={titleId}
            leading={<SheetCancel disabled={busy} confirm={changed ? 'Discard your changes?' : undefined} />}
          />
        }
        footer={
          <button type="button" className="btn btn-primary btn-lg btn-full" onClick={() => void save()} disabled={busy}>
            {busy ? 'Saving…' : 'Save template'}
          </button>
        }
      >
        {error && (
          <div className="sheet-error" role="alert">
            {error}
          </div>
        )}
        <div className="field">
          <label htmlFor="tpl-name">Name</label>
          <input id="tpl-name" value={name} maxLength={MAX_TEMPLATE_NAME} onChange={(e) => setName(e.target.value)} placeholder="e.g. Push day" autoComplete="off" />
        </div>

        <div className="sheet-label">Lifts</div>
        {items.length === 0 ? (
          <p className="sheet-hint">No lifts yet. Add the exercises you do in this workout.</p>
        ) : (
          <ul className="tpl-items">
            {items.map((item, i) => {
              const lift = lifts.find((l) => l.id === item.lift_id)
              return (
                <li key={item.lift_id} className="tpl-item">
                  <div className="tpl-item-head">
                    <span className="tpl-item-name">{lift?.exercise_name ?? 'Removed lift'}</span>
                    <IconBtn label={`Move ${lift?.exercise_name ?? 'lift'} up`} disabled={i === 0} onClick={() => setItems((p) => moveTemplateItem(p, i, i - 1))}>
                      <svg viewBox="0 0 24 24" aria-hidden>
                        <path d="m6 15 6-6 6 6" />
                      </svg>
                    </IconBtn>
                    <IconBtn label={`Move ${lift?.exercise_name ?? 'lift'} down`} disabled={i === items.length - 1} onClick={() => setItems((p) => moveTemplateItem(p, i, i + 1))}>
                      <svg viewBox="0 0 24 24" aria-hidden>
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </IconBtn>
                    <IconBtn label={`Remove ${lift?.exercise_name ?? 'lift'}`} onClick={() => setItems((p) => removeTemplateItem(p, item.lift_id))}>
                      <svg viewBox="0 0 24 24" aria-hidden>
                        <path d="M6 6l12 12M18 6 6 18" />
                      </svg>
                    </IconBtn>
                  </div>
                  <div className="tpl-item-fields">
                    <div className="tpl-item-field">
                      <span className="label">Sets</span>
                      <CountStepper
                        label={`${lift?.exercise_name ?? 'Lift'} sets`}
                        value={item.sets}
                        max={20}
                        onChange={(n) => setItems((p) => p.map((x) => (x.lift_id === item.lift_id ? { ...x, sets: n } : x)))}
                      />
                    </div>
                    <div className="tpl-item-field">
                      <span className="label">Reps</span>
                      <CountStepper
                        label={`${lift?.exercise_name ?? 'Lift'} reps`}
                        value={item.reps}
                        max={100}
                        onChange={(n) => setItems((p) => p.map((x) => (x.lift_id === item.lift_id ? { ...x, reps: n } : x)))}
                      />
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        <button type="button" className="btn btn-ghost btn-full" onClick={() => setPicking(true)}>
          Add lift
        </button>

        {onDelete && (
          <button type="button" className="session-discard" onClick={() => void remove()} disabled={busy}>
            Delete template
          </button>
        )}
      </Sheet>
      <AddLiftSheet
        open={picking}
        lifts={lifts}
        exclude={items.map((i) => i.lift_id)}
        onPick={(l) => setItems((p) => addTemplateItem(p, l))}
        onClose={() => setPicking(false)}
      />
    </>
  )
}

/** Train → Lifts → Templates: start a workout from a template, or edit, add and delete them. */
export function TemplatesSheet({ open, templates, lifts, userId, memoryOnly, onStart, onSave, onDelete, onClose, initialEditing = null }: Props) {
  const [editing, setEditing] = useState<WorkoutTemplate | null>(initialEditing)
  const [isNew, setIsNew] = useState(false)
  const titleId = 'templates-title'

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        labelledBy={titleId}
        header={
          <SheetHeader
            title="Templates"
            titleId={titleId}
            leading={<SheetCancel>Close</SheetCancel>}
            trailing={
              <button
                type="button"
                className="sheet-action sheet-action--primary"
                onClick={() => {
                  setIsNew(true)
                  setEditing(newTemplateDraft(userId, templates.length))
                }}
              >
                New
              </button>
            }
          />
        }
      >
        {templates.length === 0 ? (
          <div className="session-empty">
            <p className="session-empty-title">No templates yet</p>
            <p className="sheet-hint">Log a few sessions and GRIND suggests them, or build one yourself.</p>
          </div>
        ) : (
          <ul className="tpl-list">
            {templates.map((t) => {
              const rows = templateLifts(t, lifts)
              const focus = templateFocuses(t, lifts).join(' · ')
              return (
                <li key={t.id} className="tpl-card">
                  <div className="tpl-card-head">
                    <h3 className="tpl-card-name">{t.name}</h3>
                    {isAutoId(t.id) && <span className="tpl-tag">Suggested</span>}
                  </div>
                  <p className="tpl-card-sub">
                    {rows.length} {rows.length === 1 ? 'lift' : 'lifts'}
                    {focus ? ` · ${focus}` : ''}
                  </p>
                  {rows.length > 0 && (
                    <p className="tpl-card-lifts">
                      {rows
                        .slice(0, 4)
                        .map(({ lift, item }) => `${lift.exercise_name} ${item.sets}×${item.reps}`)
                        .join(', ')}
                      {rows.length > 4 ? `, +${rows.length - 4} more` : ''}
                    </p>
                  )}
                  <div className="tpl-card-actions">
                    <button type="button" className="btn btn-primary" disabled={rows.length === 0} onClick={() => onStart(t)}>
                      Start
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setIsNew(false)
                        setEditing(t)
                      }}
                    >
                      Edit
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {memoryOnly && <p className="sheet-hint">Template changes last until you close the app.</p>}
      </Sheet>
      <TemplateEditor
        template={editing}
        lifts={lifts}
        isNew={isNew}
        onSave={async (t) => {
          await onSave(t)
        }}
        onDelete={editing && !isNew && !isAutoId(editing.id) ? () => onDelete(editing.id) : undefined}
        onClose={() => setEditing(null)}
      />
    </>
  )
}

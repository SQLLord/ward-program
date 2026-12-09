// src/components/SaveAsTemplateModal.jsx
import React, { useState, useEffect } from 'react';
import { api } from '../utils/api';
import { useError } from '../context/ErrorContext';

// ── Strips non-template fields from formData ──────────────────────────────────
function buildTemplatePayload(formData) {
    const meetingItems = (formData.meetingOrder?.meetingItems ?? []).map(item => {
        const stripped = { id: item.id, type: item.type };
        if (item.type === 'customText') stripped.text = item.text ?? '';
        return stripped;
    });

    const coverLayout = (formData.cover?.layout ?? []).map(block => {
        if (block?.type === 'image') return { id: block.id, type: 'image' };
        return block;
    });

    return {
        programName:    formData.programName ?? '',
        cover: {
            layout:         coverLayout,
            imageBleed:     false,
            imageHeightPct: formData.cover?.imageHeightPct ?? 50,
            printSettings:  formData.cover?.printSettings ?? { preset: 'standard' },
        },
        meetingOrder: {
            conducting:    formData.meetingOrder?.conducting  ?? '',
            presiding:     formData.meetingOrder?.presiding   ?? '',
            chorister:     formData.meetingOrder?.chorister   ?? '',
            accompanist:   formData.meetingOrder?.accompanist ?? '',
            meetingItems,
            printSettings: formData.meetingOrder?.printSettings ?? { preset: 'standard' },
        },
        announcementSettings: formData.announcementSettings ?? { preset: 'standard' },
        leadershipSettings:   formData.leadershipSettings   ?? { preset: 'standard' },
        leadershipMode:       formData.leadershipMode       ?? 'default',
        schedulesMode:        formData.schedulesMode         ?? 'default',
        schedulesPublic:      formData.schedulesPublic       !== false,
    };
}

// ── Modes ─────────────────────────────────────────────────────────────────────
const MODE_LOADING = 'loading';  // looking up the template this program came from
const MODE_SOURCE  = 'source';   // program came from a template — offer to update it
const MODE_NAME    = 'name';     // entering template name
const MODE_CONFIRM = 'confirm';  // name already exists — ask overwrite or new
const MODE_SAVING  = 'saving';   // in-flight
const MODE_DONE    = 'done';     // template saved — offer next step for the program

/**
 * Next-step actions (from the builder) shown after the template is saved:
 *   canPublish        — false when panels overflow (same rule as the header buttons)
 *   onPublish, onSaveDraft, onSaveAndRepublish
 *   onExit            — leave the builder without saving the program
 */
export default function SaveAsTemplateModal({
    formData, onClose,
    canPublish = true, onPublish, onSaveDraft, onSaveAndRepublish, onExit,
}) {
    const { showToast } = useError();
    const hasSource = formData.sourceTemplateId != null;
    const [mode, setMode]       = useState(hasSource ? MODE_LOADING : MODE_NAME);
    const [name, setName]       = useState(formData.programName ?? '');
    const [existing, setExisting] = useState(null); // { id, name } if found
    const [source, setSource]   = useState(null);   // { id, name } of the source template
    const [done, setDone]       = useState(null);   // { name, updated } once saved

    const isPublished = formData.status === 'published';

    // Close the dialog, then run the builder action (it may open its own prompts)
    const closeThen = (action) => () => { onClose(); action?.(); };

    // Saving still works when panels overflow, but the template would pass the
    // problem on to every program made from it, so say so up front.
    const overflowWarning = !canPublish && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800
                        rounded-lg p-3 mb-4 text-sm text-red-700 dark:text-red-300">
            ⚠️ One or more panels in this program overflow the page. The template will
            include everything, so new programs made from it will overflow too.
            Consider fixing the overflow first.
        </div>
    );

    // ── If this program was started from a template, look it up ──────────────
    // Falls back to the normal "name" step if it was deleted or can't be loaded.
    useEffect(() => {
        if (!hasSource) return;
        let cancelled = false;
        api.get(`/templates/${formData.sourceTemplateId}`)
            .then(t => {
                if (cancelled) return;
                setSource({ id: t.id, name: t.name });
                setMode(MODE_SOURCE);
            })
            .catch(() => { if (!cancelled) setMode(MODE_NAME); });
        return () => { cancelled = true; };
    }, [hasSource, formData.sourceTemplateId]);

    const handleNameSubmit = async () => {
        const trimmed = name.trim();
        if (!trimmed) return showToast('❌ Please enter a template name.', 'error');

        setMode(MODE_SAVING);
        try {
            const result = await api.get(
                `/templates/by-name/${encodeURIComponent(trimmed)}`
            );
            if (result.exists) {
                setExisting(result);
                setMode(MODE_CONFIRM);
            } else {
                await createNew(trimmed);
            }
        } catch (err) {
            showToast('❌ Failed to check template name.', 'error');
            setMode(MODE_NAME);
        }
    };

    const createNew = async (templateName) => {
        setMode(MODE_SAVING);
        try {
            await api.post('/templates', {
                name:    templateName ?? name.trim(),
                program: buildTemplatePayload(formData),
            });
            setDone({ name: templateName ?? name.trim(), updated: false });
            setMode(MODE_DONE);
        } catch (err) {
            showToast('❌ Failed to save template.', 'error');
            setMode(MODE_NAME);
        }
    };

    // Overwrite a template's content, keeping its name.
    const updateTemplate = async (target, returnMode) => {
        setMode(MODE_SAVING);
        try {
            await api.put(`/templates/${target.id}`, {
                name:    target.name,
                program: buildTemplatePayload(formData),
            });
            setDone({ name: target.name, updated: true });
            setMode(MODE_DONE);
        } catch (err) {
            showToast('❌ Failed to update template.', 'error');
            setMode(returnMode);
        }
    };

    const overwriteExisting = () =>
        updateTemplate({ id: existing.id, name: name.trim() }, MODE_CONFIRM);

    const updateSource = () => updateTemplate(source, MODE_SOURCE);

    const saveAsNewWithSuffix = async () => {
        // Append " (2)", " (3)" etc. to avoid duplicate name
        let newName = `${name.trim()} (2)`;
        let attempt = 2;
        // Simple — just try with (2), server will accept any unique name
        await createNew(newName);
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center
                        justify-center z-50 p-4">
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl p-6
                            max-w-md w-full">

                {/* ── Template saved: what next for the program? ─────────── */}
                {mode === MODE_DONE && done && (
                    <>
                        <div className="text-center mb-5">
                            <div className="text-4xl mb-2">✅</div>
                            <h3 className="text-xl font-bold dark:text-slate-100">
                                Template {done.updated ? 'Updated' : 'Saved'}
                            </h3>
                            <p className="text-sm text-gray-500 dark:text-slate-400 mt-2">
                                <strong className="text-gray-700 dark:text-slate-200">
                                    "{done.name}"
                                </strong>{' '}
                                {done.updated ? 'has been updated' : 'has been saved'}.
                            </p>
                            <p className="text-sm text-gray-500 dark:text-slate-400 mt-2">
                                This program itself hasn't been saved yet. What would you like to do with it?
                            </p>
                        </div>

                        <div className="flex flex-col gap-2">
                            {isPublished ? (
                                <button
                                    onClick={closeThen(onSaveAndRepublish)}
                                    disabled={!canPublish}
                                    className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    💾 Save & Republish Program
                                </button>
                            ) : (
                                <>
                                    <button
                                        onClick={closeThen(onPublish)}
                                        disabled={!canPublish}
                                        className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        🚀 Publish Program
                                    </button>
                                    <button
                                        onClick={closeThen(onSaveDraft)}
                                        className="btn-secondary w-full"
                                    >
                                        📄 Save Program as Draft
                                    </button>
                                </>
                            )}
                            {!canPublish && (
                                <p className="text-xs text-red-500 dark:text-red-400 text-center">
                                    Fix the panel overflows before {isPublished ? 'republishing' : 'publishing'}.
                                </p>
                            )}
                            {onExit && (
                                <>
                                    <button
                                        onClick={closeThen(onExit)}
                                        className="btn-secondary w-full mt-2"
                                    >
                                        ✅ I'm Done — Back to Dashboard
                                    </button>
                                    <p className="text-xs text-gray-400 dark:text-slate-500 text-center">
                                        Leaves without saving changes to this program.
                                        The template is already saved.
                                    </p>
                                </>
                            )}
                            <button
                                onClick={onClose}
                                className="text-sm text-gray-400 hover:text-gray-600
                                           dark:text-slate-500 dark:hover:text-slate-300
                                           transition text-center mt-1"
                            >
                                Keep Editing
                            </button>
                        </div>
                    </>
                )}

                {/* ── Looking up source template ─────────────────────────── */}
                {mode === MODE_LOADING && (
                    <div className="text-center py-8 text-gray-500 dark:text-slate-400">
                        <div className="text-4xl mb-2">⏳</div>
                        <p>Loading...</p>
                    </div>
                )}

                {/* ── Started from a template: offer to update it ────────── */}
                {mode === MODE_SOURCE && source && (
                    <>
                        <div className="text-center mb-5">
                            <div className="text-4xl mb-2">📋</div>
                            <h3 className="text-xl font-bold dark:text-slate-100">
                                Save as Template
                            </h3>
                            <p className="text-sm text-gray-500 dark:text-slate-400 mt-2">
                                This program was started from the{' '}
                                <strong className="text-gray-700 dark:text-slate-200">
                                    "{source.name}"
                                </strong>{' '}
                                template. Update it with this program's meeting order,
                                cover layout, and conducting info?
                            </p>
                        </div>

                        {overflowWarning}

                        <div className="flex flex-col gap-2">
                            <button onClick={updateSource} className="btn-primary w-full">
                                🔄 Update "{source.name}"
                            </button>
                            <button
                                onClick={() => setMode(MODE_NAME)}
                                className="btn-secondary w-full"
                            >
                                ➕ Save as a New Template
                            </button>
                            <button
                                onClick={onClose}
                                className="text-sm text-gray-400 hover:text-gray-600
                                           dark:text-slate-500 dark:hover:text-slate-300
                                           transition text-center mt-1"
                            >
                                Cancel
                            </button>
                        </div>
                    </>
                )}

                {/* ── Enter name ─────────────────────────────────────────── */}
                {(mode === MODE_NAME || mode === MODE_SAVING) && (
                    <>
                        <div className="text-center mb-5">
                            <div className="text-4xl mb-2">📋</div>
                            <h3 className="text-xl font-bold dark:text-slate-100">
                                Save as Template
                            </h3>
                            <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
                                Meeting order, cover layout, and conducting info will be saved.
                                Hymn numbers, speaker names, and announcements will not.
                            </p>
                        </div>

                        {mode === MODE_NAME && overflowWarning}

                        <label className="label font-semibold">Template Name</label>
                        <input
                            type="text"
                            value={name}
                            onChange={e => setName(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && handleNameSubmit()}
                            className="input w-full mt-1 mb-4"
                            maxLength={200}
                            placeholder="e.g. Fast Sunday, Standard Sacrament"
                            autoFocus
                            disabled={mode === MODE_SAVING}
                        />

                        <div className="flex gap-3">
                            <button
                                onClick={onClose}
                                disabled={mode === MODE_SAVING}
                                className="btn-secondary flex-1"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleNameSubmit}
                                disabled={mode === MODE_SAVING || !name.trim()}
                                className="btn-primary flex-1"
                            >
                                {mode === MODE_SAVING ? '⏳ Checking...' : '💾 Save Template'}
                            </button>
                        </div>
                    </>
                )}

                {/* ── Name conflict prompt ────────────────────────────────── */}
                {mode === MODE_CONFIRM && (
                    <>
                        <div className="text-center mb-5">
                            <div className="text-4xl mb-2">⚠️</div>
                            <h3 className="text-xl font-bold dark:text-slate-100">
                                Template Already Exists
                            </h3>
                            <p className="text-sm text-gray-500 dark:text-slate-400 mt-2">
                                A template named{' '}
                                <strong className="text-gray-700 dark:text-slate-200">
                                    "{name.trim()}"
                                </strong>{' '}
                                already exists. What would you like to do?
                            </p>
                        </div>

                        <div className="flex flex-col gap-2">
                            <button
                                onClick={overwriteExisting}
                                className="btn-primary w-full"
                            >
                                🔄 Update Existing Template
                            </button>
                            <button
                                onClick={saveAsNewWithSuffix}
                                className="btn-secondary w-full"
                            >
                                ➕ Save as New Template
                            </button>
                            <button
                                onClick={() => setMode(MODE_NAME)}
                                className="btn-secondary w-full"
                            >
                                ✏️ Choose a Different Name
                            </button>
                            <button
                                onClick={onClose}
                                className="text-sm text-gray-400 hover:text-gray-600
                                           dark:text-slate-500 dark:hover:text-slate-300
                                           transition text-center mt-1"
                            >
                                Cancel
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}

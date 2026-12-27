import { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Film,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  Mic,
  Monitor,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  type EngineDeviceDescriptor,
  type EngineSourceCatalogItem,
  type EngineSourceRecord,
} from '../utils/mediaEngineClient';
import { SourcePropertiesModal } from './SourcePropertiesModal';

interface SourceManagerPanelProps {
  sources: EngineSourceRecord[];
  catalog: EngineSourceCatalogItem[];
  devices: EngineDeviceDescriptor[];
  onRefreshDevices: () => Promise<void>;
  onCreateSource: (payload: Record<string, unknown>) => Promise<void>;
  onUpdateSource: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteSource: (id: string) => Promise<void>;
  onDuplicateSource: (id: string) => Promise<void>;
  onReorderSources: (orderedIds: string[]) => Promise<void>;
  onConnectSource: (id: string) => Promise<void>;
  onDisconnectSource: (id: string) => Promise<void>;
  onReconnectSource: (id: string) => Promise<void>;
}

function sourceIcon(type: string) {
  if (type === 'camera' || type === 'capture-card') return Camera;
  if (type === 'microphone' || type === 'audio-interface' || type.includes('audio')) return Mic;
  if (type.includes('screen') || type.includes('window')) return Monitor;
  if (type.includes('video')) return Film;
  if (type.includes('image')) return ImageIcon;
  return Layers;
}

export function SourceManagerPanel({
  sources,
  catalog,
  devices,
  onRefreshDevices,
  onCreateSource,
  onUpdateSource,
  onDeleteSource,
  onDuplicateSource,
  onReorderSources,
  onConnectSource,
  onDisconnectSource,
  onReconnectSource,
}: SourceManagerPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [pickerCategory, setPickerCategory] = useState<'video' | 'audio' | 'graphics'>('video');
  const [clipboardSource, setClipboardSource] = useState<EngineSourceRecord | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const editingSource = sources.find((s) => s.id === editingId) ?? null;

  const handleDrop = async (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const ids = sources.map((s) => s.id);
    const fromIdx = ids.indexOf(dragId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    setDragId(null);
    await onReorderSources(ids);
  };

  const handleDelete = async (source: EngineSourceRecord) => {
    if (source.connectionStatus === 'live' && confirmDeleteId !== source.id) {
      setConfirmDeleteId(source.id);
      return;
    }
    setConfirmDeleteId(null);
    try {
      await onDeleteSource(source.id);
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete source.');
    }
  };

  const handleQuickAdd = async (item: EngineSourceCatalogItem) => {
    setActionError(null);
    try {
      await onCreateSource({
        name: `${item.label} ${sources.length + 1}`,
        sourceType: item.type,
      });
      setShowAddPicker(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not add source.');
    }
  };

  return (
    <section
      aria-label="Source Registry Manager"
      className="rounded-md border border-white/[0.08] bg-[#131720] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-2 text-[12px] font-semibold text-slate-100 hover:text-white"
        >
          <Layers className="w-3.5 h-3.5 text-blue-400" />
          <span>Source Registry ({sources.length})</span>
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>

        <div className="flex items-center gap-1.5">
          {clipboardSource && (
            <button
              type="button"
              onClick={() => void onDuplicateSource(clipboardSource.id)}
              title={`Paste copy of ${clipboardSource.name}`}
              className="h-7 px-2 rounded border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] text-[10.5px] text-slate-200"
            >
              Paste Copy
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setExpanded(true);
              setShowAddPicker((prev) => !prev);
            }}
            className="h-7 px-2.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium inline-flex items-center gap-1"
          >
            <Plus className="w-3 h-3" />
            <span>Register Source</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-white/[0.08] bg-[#0B0E14] p-2.5 space-y-2">
          {showAddPicker && (
            <div className="rounded border border-white/10 bg-[#131720] p-2.5 space-y-2">
              <div className="flex items-center gap-1">
                {(['video', 'audio', 'graphics'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setPickerCategory(cat)}
                    className={`px-2.5 py-1 rounded text-[11px] capitalize font-medium ${
                      pickerCategory === cat
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {catalog
                  .filter((item) => item.category === pickerCategory)
                  .map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      disabled={item.availability === 'requires-addon'}
                      onClick={() => void handleQuickAdd(item)}
                      title={item.availabilityNote}
                      className="text-left rounded border border-white/[0.08] bg-[#0B0E14] hover:border-blue-500/50 disabled:opacity-45 disabled:cursor-not-allowed px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11.5px] font-medium text-slate-100">
                          {item.label}
                        </span>
                        <span
                          className={`text-[9px] font-mono uppercase ${
                            item.availability === 'supported'
                              ? 'text-emerald-400'
                              : item.availability === 'browser-only'
                              ? 'text-blue-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {item.availability === 'supported'
                            ? 'Ready'
                            : item.availability === 'browser-only'
                            ? 'Browser'
                            : 'Addon Req'}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 truncate mt-0.5">
                        {item.description}
                      </p>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {actionError && (
            <div className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200">
              {actionError}
            </div>
          )}

          {sources.length === 0 ? (
            <p className="py-3 text-center text-[11px] text-slate-500">
              No persistent sources registered yet. Click <strong>Register Source</strong> to add a reusable Video, Audio, or Graphics source.
            </p>
          ) : (
            <div className="space-y-1">
              {sources.map((src) => {
                const Icon = sourceIcon(src.sourceType);
                const dotColor =
                  src.connectionStatus === 'live'
                    ? 'bg-emerald-400'
                    : src.connectionStatus === 'connecting'
                    ? 'bg-blue-400'
                    : src.connectionStatus === 'busy' || src.connectionStatus === 'signal-loss'
                    ? 'bg-amber-400'
                    : src.connectionStatus === 'error'
                    ? 'bg-red-500'
                    : 'bg-slate-600';
                return (
                  <div
                    key={src.id}
                    draggable={!src.locked}
                    onDragStart={() => setDragId(src.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => void handleDrop(src.id)}
                    className="flex items-center gap-2 rounded border border-white/[0.06] bg-[#131720] px-2 py-1.5 text-[11.5px]"
                  >
                    <GripVertical className="w-3.5 h-3.5 text-slate-600 cursor-grab shrink-0" />
                    <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} title={src.connectionStatus} />
                    <Icon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-slate-100 truncate">{src.name}</span>
                        <span className="text-[9.5px] font-mono uppercase text-slate-500">
                          {src.sourceType}
                        </span>
                        {src.sceneIds.length > 1 && (
                          <span className="inline-flex items-center gap-0.5 text-[9.5px] text-blue-400">
                            <Link2 className="w-2.5 h-2.5" />×{src.sceneIds.length}
                          </span>
                        )}
                      </div>
                      {src.lastError && (
                        <p className="text-[10px] text-amber-400 truncate">{src.lastError}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onUpdateSource(src.id, { enabled: !src.enabled })}
                        title={src.enabled ? 'Hide / disable source' : 'Show / enable source'}
                        className="p-1 rounded hover:bg-white/10 text-slate-300"
                      >
                        {src.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-600" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onUpdateSource(src.id, { locked: !src.locked })}
                        title={src.locked ? 'Unlock source' : 'Lock source'}
                        className="p-1 rounded hover:bg-white/10 text-slate-300"
                      >
                        {src.locked ? <Lock className="w-3.5 h-3.5 text-amber-400" /> : <Unlock className="w-3.5 h-3.5 text-slate-500" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setClipboardSource(src)}
                        title="Copy source"
                        className="p-1 rounded hover:bg-white/10 text-slate-400"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      {(src.connectionStatus === 'disconnected' || src.connectionStatus === 'error' || src.connectionStatus === 'signal-loss') && (
                        <button
                          type="button"
                          onClick={() => void onReconnectSource(src.id)}
                          title="Reconnect source"
                          className="p-1 rounded hover:bg-white/10 text-amber-400"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingId(src.id)}
                        title="Source properties"
                        className="p-1 rounded hover:bg-white/10 text-slate-300"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === src.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDelete(src)}
                          className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold"
                        >
                          Confirm?
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleDelete(src)}
                          title="Delete source"
                          className="p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {editingSource && (
        <SourcePropertiesModal
          source={editingSource}
          devices={devices}
          onRefreshDevices={onRefreshDevices}
          onClose={() => setEditingId(null)}
          onApply={onUpdateSource}
          onConnect={onConnectSource}
          onDisconnect={onDisconnectSource}
          onReconnect={onReconnectSource}
        />
      )}
    </section>
  );
}

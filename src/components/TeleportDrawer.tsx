'use client';

import { useEffect } from 'react';
import { CheckCircle2, MapPin, X } from 'lucide-react';
import { LANDMARKS } from '@/engine/systems/landmarks';

interface TeleportDrawerProps {
  open: boolean;
  discoveredIds: string[];
  onSelect: (landmarkId: string) => void;
  onClose: () => void;
}

export default function TeleportDrawer({
  open,
  discoveredIds,
  onSelect,
  onClose,
}: TeleportDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const discoveredSet = new Set(discoveredIds);

  return (
    <div
      className="tp-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="MUJ Campus Fast Travel Map"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tp-drawer-card">
        <div className="tp-drawer-header">
          <div>
            <h2 className="tp-drawer-title">Campus Fast Travel</h2>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {discoveredIds.length} / {LANDMARKS.length} landmarks discovered • Click any spot to teleport
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: '7px 12px', borderRadius: 10 }}
            onClick={onClose}
            aria-label="Close fast travel map"
          >
            <X size={16} />
            Close
          </button>
        </div>

        <div className="tp-grid">
          {LANDMARKS.map((lm) => {
            const isDisc = discoveredSet.has(lm.id);
            return (
              <button
                key={lm.id}
                type="button"
                className="tp-card"
                onClick={() => {
                  onSelect(lm.id);
                  onClose();
                }}
              >
                <div className="tp-card-cat" style={{ color: lm.color }}>
                  <span>{lm.category}</span>
                  {isDisc ? (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        color: '#fbbf24',
                      }}
                    >
                      <CheckCircle2 size={12} />
                      Visited
                    </span>
                  ) : (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        color: 'var(--text-muted)',
                      }}
                    >
                      <MapPin size={11} />
                      Unvisited
                    </span>
                  )}
                </div>
                <div className="tp-card-title">{lm.name}</div>
                <div className="tp-card-desc">{lm.description}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

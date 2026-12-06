import { useEffect, useState } from 'react';
import { getFaults, setFaults, subscribeFaults, type MockFaults } from '../data/mock/faults';

const TOGGLES: { key: keyof MockFaults; label: string }[] = [
  { key: 'failSearch', label: '搜索失败' },
  { key: 'failSaveDraft', label: '保存草稿失败' },
  { key: 'failLoadDraft', label: '恢复草稿失败' },
  { key: 'failCreateShare', label: '生成分享失败' },
  { key: 'failGetShare', label: '打开分享失败' },
];

/** 仅模拟数据模式显示：注入延迟与网络故障，验证边界情况 */
export function MockDevPanel() {
  const [open, setOpen] = useState(false);
  const [faults, set] = useState(getFaults);
  useEffect(() => subscribeFaults(set), []);
  const active = TOGGLES.filter((t) => faults[t.key]).length;

  return (
    <div className={`devpanel${open ? ' devpanel--open' : ''}`}>
      <button type="button" className="devpanel__toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        模拟器{active ? ` · ${active} 项故障` : ''}
      </button>
      {open && (
        <div className="devpanel__body" role="group" aria-label="模拟数据调试">
          <p className="devpanel__note">当前使用模拟数据。可注入故障验证重试流程：</p>
          {TOGGLES.map((t) => (
            <label key={t.key} className="devpanel__row">
              <input type="checkbox" checked={!!faults[t.key]} onChange={(e) => setFaults({ [t.key]: e.target.checked })} />
              {t.label}
            </label>
          ))}
          <label className="devpanel__row">
            网络延迟
            <select value={faults.latencyMs} onChange={(e) => setFaults({ latencyMs: Number(e.target.value) })}>
              {[0, 350, 1200, 3000].map((ms) => (
                <option key={ms} value={ms}>
                  {ms} ms
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

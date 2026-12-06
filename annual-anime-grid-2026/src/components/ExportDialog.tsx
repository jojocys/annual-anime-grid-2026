import { useEffect, useRef, useState } from 'react';
import type { ResolvedSlot } from '../data/api';
import { coverUrlForExport } from '../data';
import { downloadBlob, exportFileName, renderGridImage, type ExportResult } from '../lib/exportImage';

interface Props {
  disabled?: boolean;
  nickname: string;
  slots: ResolvedSlot[];
  className?: string;
}

type Status = { kind: 'idle' } | { kind: 'pending'; loaded: number; total: number } | { kind: 'error' };

/** “导出图片”按钮 + 预览对话框（移动端可长按图片保存）。编辑页与只读分享页共用 */
export function ExportButton({ disabled, nickname, slots, className = 'btn btn--primary' }: Props) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [preview, setPreview] = useState<(ExportResult & { url: string }) | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const runId = useRef(0);

  useEffect(() => {
    if (preview && dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal?.();
    return () => {
      if (preview) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  const run = async () => {
    const id = ++runId.current;
    setStatus({ kind: 'pending', loaded: 0, total: slots.length });
    try {
      const exportSlots = slots.map(({ anime }) => ({ anime: { ...anime, coverUrl: coverUrlForExport(anime) } }));
      const result = await renderGridImage(
        { nickname, slots: exportSlots },
        { onProgress: (loaded, total) => id === runId.current && setStatus({ kind: 'pending', loaded, total }) },
      );
      if (id !== runId.current) return;
      setPreview({ ...result, url: URL.createObjectURL(result.blob) });
      setStatus({ kind: 'idle' });
    } catch {
      if (id === runId.current) setStatus({ kind: 'error' });
    }
  };

  const close = () => {
    dialogRef.current?.close();
    setPreview(null);
  };

  const pending = status.kind === 'pending';
  const failed = preview ? preview.covers.filter((c) => c === 'failed').length : 0;
  const missing = preview ? preview.covers.filter((c) => c === 'missing').length : 0;

  return (
    <>
      <button type="button" className={className} disabled={disabled || pending} onClick={run} aria-busy={pending}>
        {pending ? (status.loaded < status.total ? `加载封面 ${status.loaded}/${status.total}…` : '生成图片中…') : '导出图片'}
      </button>
      {status.kind === 'error' && (
        <p className="inline-error" role="alert">
          图片生成失败
          <button type="button" className="btn btn--small" onClick={run}>
            重试
          </button>
        </p>
      )}
      {preview && (
        <dialog
          ref={dialogRef}
          className="dialog dialog--export"
          onClose={() => setPreview(null)}
          onClick={(e) => e.target === e.currentTarget && close()}
          aria-label="导出图片预览"
          data-covers={preview.covers.join(',')}
        >
          <div className="dialog__body">
            <div className="dialog__stage">
              <img className="dialog__img" src={preview.url} alt="评选表图片预览" data-testid="export-preview" />
            </div>
            {(failed > 0 || missing > 0) && (
              <p className="dialog__notice" data-testid="export-cover-notice">
                {failed > 0 && `${failed} 张封面加载失败（网络问题或图片源不允许跨域），`}
                {missing > 0 && `${missing} 部作品暂无封面，`}
                已用占位封面代替。
                {failed > 0 && (
                  <button type="button" className="btn btn--small" onClick={run} disabled={pending}>
                    {pending ? '重新生成中…' : '重新加载封面'}
                  </button>
                )}
              </p>
            )}
            <div className="dialog__actions">
              <span className="dialog__tip">
                {preview.width}×{preview.height} PNG · 手机上可长按图片保存
              </span>
              <button type="button" className="btn" onClick={close}>
                关闭
              </button>
              <button type="button" className="btn btn--primary" onClick={() => downloadBlob(preview.blob, exportFileName(nickname))}>
                下载 PNG
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}

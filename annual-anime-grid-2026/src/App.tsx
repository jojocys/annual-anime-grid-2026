import { DATA_SOURCE } from './data';
import { Editor } from './components/Editor';
import { MockDevPanel } from './components/MockDevPanel';
import { SharedView } from './components/SharedView';
import { goEditor, useRoute } from './lib/router';

export function App() {
  const route = useRoute();
  return (
    <div className="app">
      <header className="topbar">
        <a
          className="brand"
          href="#/"
          onClick={(e) => {
            e.preventDefault();
            goEditor();
          }}
        >
          <span className="brand__text">
            <b>2026</b> 动画自选九宫格
          </span>
        </a>
        {DATA_SOURCE === 'mock' && <span className="badge" title="当前为模拟数据，真实服务接入后自动切换">模拟数据</span>}
      </header>
      {route.name === 'share' ? <SharedView key={route.shareId} shareId={route.shareId} /> : <Editor />}
      {DATA_SOURCE === 'mock' && <MockDevPanel />}
    </div>
  );
}

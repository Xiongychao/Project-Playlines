(() => {
  const PL = window.PL;
  const storageKey = 'playlines-creator-v1';
  const examplePrompt = '从半场五对五开始。进攻 4 号给持球 1 号上提掩护，1 号从持球侧借过，读到空位后把球交给顺下到禁区的 4 号。';
  const special = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };
  let state = load();
  let sourceTemplate;

  function load() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey));
      if (stored && typeof stored.prompt === 'string') return stored;
    } catch {}
    return { prompt: '', result: null };
  }

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  async function compile(result) {
    if (!sourceTemplate) {
      const response = await fetch('./standalone.html');
      if (!response.ok) throw new Error('未能加载回放程序。');
      sourceTemplate = await response.text();
    }
    const data = JSON.stringify({ play: result.play, source: result.source }).replace(/[<>&\u2028\u2029]/g, (char) => special[char]);
    return sourceTemplate.replace('__PLAYLINES_PAYLOAD__', () => data);
  }

  function download(html, title) {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html; charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 65) || 'playlines'}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 15_000);
  }

  PL.renderGenerator = (host) => {
    host.innerHTML = `<div class="creator-wrap">
      <header class="creator-head"><h1>AI 生成战术</h1><p>描述开场、跑位和终结方式，生成一份可播放、逐帧查看的五对五战术应用。</p></header>
      <div class="creator-grid">
        <section class="creator-card">
          <form class="creator-form">
            <label for="idea">你的战术需求</label>
            <textarea id="idea" name="prompt" required maxlength="1400" placeholder="例如：半场西班牙挡拆，3 号给顺下的 5 号补背掩护，最后外弹接球。"></textarea>
            <div class="creator-actions"><button type="submit" class="btn primary" data-generate>生成战术应用</button>
              <button type="button" class="btn" data-example>查看离线示例</button></div>
          </form>
          <p class="creator-status" role="status" aria-live="polite"></p>
        </section>
        <section class="creator-card creator-result" aria-label="生成结果"></section>
      </div>
    </div>`;
    const form = host.querySelector('form');
    const idea = host.querySelector('#idea');
    const status = host.querySelector('.creator-status');
    const resultPanel = host.querySelector('.creator-result');
    const submit = host.querySelector('[data-generate]');
    const example = host.querySelector('[data-example]');
    let active;
    let disposed = false;
    let renderSequence = 0;
    idea.value = state.prompt;

    function report(message, error = false) {
      status.textContent = message;
      status.dataset.tone = error ? 'error' : '';
    }

    async function renderResult() {
      const sequence = ++renderSequence;
      const result = state.result;
      if (!result) {
        resultPanel.innerHTML = '<div class="creator-empty"><h2>应用预览</h2><p>提交需求或打开示例后，可以在这里操作生成的回放。</p></div>';
        return;
      }
      const { play, source, prompt } = result;
      resultPanel.innerHTML = `<small>${source === 'ai' ? '在线 AI 生成' : '离线示例 · 预制战术'}</small>
        <h2>${PL.escape(play.title)}</h2>
        <details class="creator-request"><summary>${source === 'ai' ? '生成时的需求' : '示例对应的需求'}</summary><p>${PL.escape(prompt)}</p></details>
        <div class="creator-actions"><button type="button" class="btn" data-export disabled>下载 HTML</button>
          <button type="button" class="btn" data-open>在画板中编辑</button></div>
        <iframe title="战术应用预览" sandbox="allow-scripts"></iframe>`;
      const exportButton = resultPanel.querySelector('[data-export]');
      resultPanel.querySelector('[data-open]').addEventListener('click', () => {
        const id = result.draftId || PL.newId();
        try {
          if (!result.draftId || (!PL.hasDraft(id) && !PL.getPlay(id))) {
            PL.saveDraft({ ...PL.clone(play), id, generation: { prompt, source } });
            result.draftId = id;
            save();
          }
          PL.go('editor', { id });
        } catch {
          report('浏览器暂时无法保存到画板，你仍可下载 HTML。', true);
        }
      });
      try {
        const html = await compile(result);
        if (disposed || sequence !== renderSequence) return;
        resultPanel.querySelector('iframe').srcdoc = html;
        exportButton.disabled = false;
        exportButton.addEventListener('click', () => download(html, play.title));
      } catch {
        if (!disposed && sequence === renderSequence) report('预览程序加载失败，请重新打开页面后再试。', true);
      }
    }

    idea.addEventListener('input', () => {
      state.prompt = idea.value;
      if (!save()) report('浏览器存储不可用，刷新可能会丢失当前需求。', true);
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const prompt = idea.value.trim();
      if (!prompt) return report('请先输入战术需求。', true);
      if (active) return;
      state.prompt = idea.value;
      save();
      const request = new AbortController();
      active = request;
      submit.disabled = true;
      example.disabled = true;
      report('在线模型正在编排十人的站位和关键帧…');
      try {
        const response = await fetch('./api/generate', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt }), signal: request.signal
        });
        const data = await response.json();
        if (!response.ok || data.source !== 'ai' || !data.play) {
          throw new Error(data.error || '没有收到可播放的战术。');
        }
        if (disposed) return;
        state.result = { prompt, play: data.play, source: data.source };
        const stored = save();
        report(stored ? '需求与结果已存入当前浏览器。' : '生成已完成，浏览器存储失败。请下载 HTML。', !stored);
        await renderResult();
      } catch (error) {
        if (!disposed) report(error instanceof TypeError ? '暂时无法连接生成服务。你可以打开离线示例。' : error.message, true);
      } finally {
        active = null;
        submit.disabled = false;
        example.disabled = false;
      }
    });
    example.addEventListener('click', () => {
      const lecture = PL.teaching.find((play) => play.id === 'roll');
      if (!lecture) return report('离线示例暂时无法读取。', true);
      const play = PL.clone(lecture);
      Object.assign(play, { side: 'personal', title: '示例 · 高位挡拆顺下' });
      state.result = { prompt: examplePrompt, play, source: 'example' };
      const stored = save();
      report(stored ? '已打开预制示例。' : '已打开预制示例，当前浏览器无法保存。', !stored);
      renderResult();
    });
    if (state.result) report('已恢复当前浏览器中的最近结果。');
    renderResult();
    return () => {
      disposed = true;
      active?.abort();
    };
  };
})();

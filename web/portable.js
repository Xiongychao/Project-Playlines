(() => {
  const PL = window.PL;
  const special = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };
  let sourceTemplate;

  async function compile(result) {
    if (!sourceTemplate) {
      const response = await fetch('./standalone.html');
      if (!response.ok) throw new Error('未能加载回放程序。');
      const template = await response.text();
      if (!template.includes('<script id="play-data" type="application/json">__PLAYLINES_PAYLOAD__</script>')) {
        throw new Error('回放程序不完整，请重试。');
      }
      sourceTemplate = template;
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

  PL.compilePortable = compile;
  PL.downloadPortable = download;
})();

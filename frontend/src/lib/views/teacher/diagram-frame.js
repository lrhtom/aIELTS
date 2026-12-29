// Runs only in an opaque, sandboxed document. Never accept code or configuration.
(async () => {
  const host = document.querySelector('main');
  const failure = document.querySelector('p');
  try {
    const source = decodeURIComponent(host.dataset.diagram);
    host.removeAttribute('data-diagram');
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      theme: 'neutral',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      maxEdges: 180,
      maxTextSize: 12000,
    });
    const { svg } = await mermaid.render('tutorDiagram', source);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    if (doc.documentElement.localName !== 'svg') throw Error();
    for (const node of doc.querySelectorAll('a,script,foreignObject,image,animate,set')) node.remove();
    host.replaceChildren(document.importNode(doc.documentElement, true));
    failure.hidden = true;
    new ResizeObserver(() => parent.postMessage({ type: 'tutor-size', height: host.offsetHeight }, '*')).observe(host);
  } catch {
    failure.hidden = false;
  }
})();

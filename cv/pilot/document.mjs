// The only input to screen and print rendering is the addressed projection.
export function renderDocument(root, cv) {
  function append(tag, parent, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    parent.append(node);
    return node;
  }
  root.replaceChildren();
  root.lang = cv.locale;
  root.dataset.mode = cv.mode;
  append("p", root, cv.heading).className = "cv-kind";
  if (cv.name) append("h2", root, cv.name);
  append("p", root, cv.declaration);
  if (cv.recipient) append("p", root, cv.recipient);
  for (const section of cv.sections) {
    const block = append("section", root, "");
    block.dataset.section = section.id;
    append("h3", block, section.title);
    for (const {label, value} of section.rows) {
      const row = append("p", block, "");
      append("strong", row, label);
      row.append(" — ", value);
    }
  }
}

export function printDocument(cv) {
  const root = document.getElementById("cv-print");
  const originalTitle = document.title;
  renderDocument(root, cv);
  // Chromium proposes the document title as a filename in Save as PDF.
  document.title = "Roadline-CV-" + cv.mode + "-" + cv.locale;
  function clear() {
    root.replaceChildren();
    document.title = originalTitle;
    window.removeEventListener("afterprint", clear);
  }
  window.addEventListener("afterprint", clear);
  try { window.print(); } catch (error) { clear(); throw error; }
}

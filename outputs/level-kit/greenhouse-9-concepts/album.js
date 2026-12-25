// Loaded as a classic script so the album also works from a local folder.
(() => {
  const el = id => document.getElementById(id);
  const dialog = document.querySelector("dialog");
  const frames = window.greenhouseFrames;
  const pad = n => String(n).padStart(2,"0");
  const total = frames.length;
  const strip = el("strip");
  let current = 0;
  let inGame = false;

  function showImage() {
    const {title, file, reference} = frames[current];
    const url = inGame ? reference : file;
    el("art").alt = title + (inGame ? " — архівний макет" : " — концепт");
    el("art").src = url;
    el("full").href = url;
    el("save").href = url;
    el("after").setAttribute("aria-pressed", String(!inGame));
    el("before").setAttribute("aria-pressed", String(inGame));
  }

  function render() {
    const index = frames.findIndex(frame => location.hash === "#" + frame.file.split(".")[0]);
    current = index < 0 ? 0 : index;
    const frame = frames[current];
    document.title = frame.title + " · Теплиця №9";
    for (const key of ["title","where","surface","light","play"]) el(key).textContent = frame[key];
    el("count").textContent = pad(current+1) + " / " + total;
    for (const parent of [strip, el("grid")]) {
      for (const button of parent.children) button.removeAttribute("aria-current");
      parent.children[current].setAttribute("aria-current","page");
    }
    const tab = strip.children[current];
    strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
    showImage();
  }

  function choose(i) {
    current = (i+total)%total;
    if (dialog.open) dialog.close();
    const hash = "#" + frames[current].file.split(".")[0];
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  frames.forEach(({file, title},i) => {
    for (const parent of [strip,el("grid")]) {
      const btn = document.createElement("button");
      const img = document.createElement("img");
      const number = document.createElement("span");
      img.src = file;
      img.loading = "lazy";
      img.alt = "";
      number.textContent = pad(i+1);
      btn.append(img,number);
      btn.setAttribute("aria-label",pad(i+1)+" · "+title);
      btn.title = title;
      if (parent !== strip) btn.append(title);
      btn.onclick = () => choose(i);
      parent.append(btn);
    }
  });
  el("prev").onclick = () => choose(current-1);
  el("next").onclick = () => choose(current+1);
  el("after").onclick = () => { inGame = false; showImage(); };
  el("before").onclick = () => { inGame = true; showImage(); };
  el("all").onclick = () => {
    dialog.showModal();
    el("grid").children[current].focus();
  };
  el("close").onclick = () => dialog.close();
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
  window.addEventListener("hashchange",render);
  window.addEventListener("keydown",event => {
    if (dialog.open || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === "ArrowRight") choose(current+1);
    else if (event.key === "ArrowLeft") choose(current-1);
    else if (event.code === "Space" && !event.repeat && !event.target.closest("button, a")) { inGame = !inGame; showImage(); }
    else return;
    event.preventDefault();
  });
  render();
})();

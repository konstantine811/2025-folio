const boxes = Array.from(document.querySelectorAll("#list input"));
const score = document.getElementById("score");
const bar = document.querySelector("progress");
const key = "gh9.environment.v1";
function update() {
  const done = boxes.filter(box => box.checked).map(box => box.value);
  bar.max = boxes.length;
  bar.value = done.length;
  score.textContent = done.length + " / " + boxes.length;
  try { localStorage.setItem(key, JSON.stringify(done)); }
  catch { document.getElementById("storage").textContent = "Позначки діють, доки сторінку відкрито."; }
}
try {
  const saved = JSON.parse(localStorage.getItem(key) || "[]");
  boxes.forEach(box => { box.checked = Array.isArray(saved) && saved.includes(box.value); });
} catch { /* Storage is optional for a local file. */ }
boxes.forEach(box => box.addEventListener("change", update));
update();
if (location.protocol === "file:") {
  for (const link of document.querySelectorAll('a[href^="/three-level-kit"]')) {
    link.href = "http://localhost:5173" + link.getAttribute("href");
  }
}
const views = document.querySelectorAll("#review button");
const photo = document.getElementById("review-image");
for (const view of views) {
  view.addEventListener("click", () => {
    for (const button of views) button.setAttribute("aria-pressed", String(button === view));
    photo.src = view.dataset.src;
    photo.alt = "Теплиця №9 · " + view.textContent;
    document.getElementById("review-link").href = photo.src;
  });
}

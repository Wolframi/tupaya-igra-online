(() => {
  const themes = ["clay", "night"];
  const key = "tupayaTheme";
  const root = document.documentElement;

  try {
    const saved = localStorage.getItem(key);
    if (themes.includes(saved)) root.dataset.theme = saved;
  } catch {
    // The theme picker still works when browser storage is unavailable.
  }

  document.addEventListener("DOMContentLoaded", () => {
    const picker = document.getElementById("theme");
    const trigger = picker.querySelector("summary");
    const label = document.getElementById("theme-name");
    const options = [...picker.querySelectorAll(".theme-option")];

    function showTheme(theme) {
      root.dataset.theme = theme;
      for (const option of options) {
        const selected = option.dataset.themeValue === theme;
        option.setAttribute("aria-pressed", String(selected));
        if (selected) {
          const name = option.lastElementChild.textContent;
          label.textContent = name;
          trigger.setAttribute("aria-label", `Цветовая тема: ${name}`);
        }
      }
    }

    function closePicker() {
      picker.open = false;
      trigger.focus();
    }

    showTheme(root.dataset.theme || "clay");
    for (const option of options) option.addEventListener("click", () => {
      const theme = option.dataset.themeValue;
      showTheme(theme);
      closePicker();
      try {
        localStorage.setItem(key, theme);
      } catch {
        // This selection will last until the page is closed.
      }
    });

    picker.addEventListener("keydown", event => {
      if (event.key !== "Escape" || !picker.open) return;
      event.preventDefault();
      closePicker();
    });

    picker.addEventListener("toggle", () => {
      trigger.setAttribute("aria-expanded", String(picker.open));
    });

    document.addEventListener("pointerdown", event => {
      if (!picker.contains(event.target)) picker.open = false;
    });
    picker.addEventListener("focusout", event => {
      if (event.relatedTarget && !picker.contains(event.relatedTarget)) picker.open = false;
    });
  });
})();

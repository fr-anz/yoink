// Runs in <head>, before first paint, so extension pages never flash the wrong
// theme. A classic script (not a module) is what blocks rendering; the extension
// CSP allows it because it is served from the extension itself. useSettings
// keeps the cache (`extdrop-theme`) current and applies live changes.
(function () {
  var cached = localStorage.getItem("extdrop-theme");
  var dark =
    cached === "dark" || (cached !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  var root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
})();

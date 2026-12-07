// Bookmarks created before password login carried the owner invitation in the fragment.
if (/^#[A-Za-z0-9_-]{20,128}$/.test(location.hash)) {
  location.replace("/review/dashboard/open/" + location.hash);
}

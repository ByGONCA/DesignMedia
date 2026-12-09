const CONTROLLED_TAG_RULES = [
  ['minimal', /\bminimal(?:ist|ism)?\b/],
  ['glassmorphism', /\bglass(?:morphism|y)?\b/],
  ['neumorphism', /\bneumorph(?:ic|ism)?\b/],
  ['gradient', /\b(?:gradient|mesh|aurora|shader)\b/],
  ['dark', /\bdark(?:\s|-)?(?:mode|theme|ui)?\b/],
  ['light', /\blight(?:\s|-)?(?:mode|theme|ui)?\b/],
  ['animated', /\b(?:animat(?:ed|ion)|motion|transition|micro-?interaction|hover|parallax|marquee)\b/],
  ['interactive', /\b(?:interactive|playground|draggable|sortable|carousel|slider|toggle)\b/],
  ['3d', /\b3d\b|\bglobe\b|\bperspective\b/],
  ['saas', /\bsaas\b|\bpricing\b|\bcrm\b/],
  ['dashboard', /\bdashboard\b|\banalytics\b|\bmetrics\b|\bchart\b/],
  ['landing-page', /\blanding(?:\s|-)?page\b|\bhero\b|\bcta\b/],
  ['typography', /\b(?:typography|typeface|font|text\s+flip|text\s+reveal)\b/],
  ['illustration', /\billustrat(?:ion|ions)\b|\b3d\s+character\b/],
  ['loader', /\b(?:loader|preloader|spinner|skeleton)\b/],
  ['button', /\bbuttons?\b/],
  ['card', /\bcards?\b|\bbento\b/],
  ['form', /\b(?:forms?|inputs?|select|picker|checkbox|switch)\b/],
  ['modal', /\b(?:modals?|dialogs?|drawers?|popover|tooltip)\b/],
  ['navigation', /\b(?:navbar|navigation|sidebar|menu|tabs|breadcrumb)\b/],
];

function extractControlledTags(item) {
  const existing = Array.isArray(item?.tags) ? item.tags : [];
  const tags = new Set(existing.map((t) => String(t).toLowerCase().trim()).filter(Boolean));

  const text = `${item?.title || ''} ${item?.description || ''} ${item?.category || ''} ${item?.subcategory || ''}`.toLowerCase();

  for (const [tag, re] of CONTROLLED_TAG_RULES) {
    if (re.test(text)) tags.add(tag);
  }

  if (item?.mediaType === 'video') {
    tags.add('video');
    tags.add('animated');
  }
  const url = String(item?.mediaUrl || '').toLowerCase();
  if (/\.svg(\?.*)?$/.test(url) || url.startsWith('data:image/svg+xml')) {
    tags.add('svg');
  }
  if (/\.gif(\?.*)?$/.test(url)) {
    tags.add('gif');
    tags.add('animated');
  }

  return Array.from(tags).slice(0, 12);
}

module.exports = {
  CONTROLLED_TAG_RULES,
  extractControlledTags,
};

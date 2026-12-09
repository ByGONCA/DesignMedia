const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { ensureItemProperties } = require('./schema');

const DATA_DIR = process.env.DESIGNMEDIA_DATA_DIR
  ? path.resolve(process.env.DESIGNMEDIA_DATA_DIR)
  : path.join(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'vault.json');

let dbCache = null;
const pendingWrites = new Map();

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function makeTmpPath(targetPath) {
  return `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
}

function atomicWriteJsonSync(filePath, data, { pretty = true } = {}) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = makeTmpPath(filePath);
  const payload = pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

function atomicWriteJson(filePath, data, { pretty = true } = {}) {
  const prev = pendingWrites.get(filePath) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const dir = path.dirname(filePath);
      await fs.promises.mkdir(dir, { recursive: true });
      const tmpPath = makeTmpPath(filePath);
      const payload = pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
      try {
        await fs.promises.writeFile(tmpPath, payload, 'utf8');
        await fs.promises.rename(tmpPath, filePath);
      } catch (err) {
        await fs.promises.unlink(tmpPath).catch(() => {});
        throw err;
      }
    });
  pendingWrites.set(filePath, next);
  return next;
}

function getDefaultXBookmarksState() {
  return {
    inbox: [],
    recentAutoImported: [],
    processedIds: [],
    lastSyncAt: null,
    lastSyncSource: null,
    lastSyncStats: null,
    settings: {
      autoImportHighConfidence: true,
      highConfidenceThreshold: 75,
      reviewThreshold: 40,
      defaultCollectionId: '',
      importMedia: true,
      importSites: true,
      importPrompts: true,
      useVisionAi: true,
    },
  };
}

function getDefaultData() {
  return {
    settings: {
      aiProvider: 'ollama',
      aiEndpoint: 'http://127.0.0.1:11434',
      aiModel: '',
      autoAnalyze: true,
    },
    collections: [
      { id: 'col-landing', name: 'Landing Pages', color: '#f97316' },
      { id: 'col-ui', name: 'UI & Components', color: '#3b82f6' },
    ],
    sites: [
      { id: 'site-horizonx', name: 'HorizonX', url: 'https://horizonx.so', description: 'Premium UI Asset Library', category: 'UI component' },
      { id: 'site-bencho', name: 'Bencho', url: 'https://bencho.dev', description: 'Interactive UI components', category: 'UI component' },
      { id: 'site-transitions', name: 'Transitions.dev', url: 'https://transitions.dev', description: 'Smooth UI transitions', category: 'Launch video' },
      { id: 'site-boardui', name: 'BoardUI', url: 'https://www.boardui.com', description: 'Beautiful UI components for modern products', category: 'UI component' },
      { id: 'site-obsidianui', name: 'ObsidianUI', url: 'https://www.obsidianui.dev', description: 'Animated React components', category: 'UI component' },
      { id: 'site-aceternity', name: 'Aceternity UI', url: 'https://ui.aceternity.com/components', description: 'Animated React components', category: 'UI component' },
      { id: 'site-astryx', name: 'Astryx', url: 'https://astryx.atmeta.com', description: 'Customizable React design system', category: 'UI component' },
      { id: 'site-affectui', name: 'affectUI', url: 'https://www.affectui.com', description: 'UI components & design blocks', category: 'UI component' },
      { id: 'site-librariesdev', name: 'Libraries.dev', url: 'https://libraries.dev', description: 'Curated developer & UI libraries', category: 'UI component' },
      { id: 'site-reactbits', name: 'React Bits', url: 'https://reactbits.dev', description: 'Animated React components', category: 'UI component' },
      { id: 'site-magicui', name: 'Magic UI', url: 'https://magicui.design', description: 'Animated components for landing pages', category: 'UI component' },
      { id: 'site-21stdev', name: '21st.dev', url: 'https://21st.dev', description: 'Copy-paste community UI components', category: 'UI component' },
      { id: 'site-shadcn', name: 'shadcn/ui', url: 'https://ui.shadcn.com', description: 'Accessible & customizable UI components', category: 'UI component' },
      { id: 'site-motionprim', name: 'Motion Primitives', url: 'https://motion-primitives.com', description: 'Motion & animation components', category: 'Launch video' },
      { id: 'site-cultui', name: 'Cult UI', url: 'https://cult-ui.com', description: 'Curated React UI components', category: 'UI component' },
      { id: 'site-animateui', name: 'Animate UI', url: 'https://animate-ui.com', description: 'Animated React UI primitives', category: 'Launch video' },
      { id: 'site-scrolltide-comp', name: 'Scrolltide Components', url: 'https://scrolltide.co/components', description: 'Ready-made UI blocks & sections', category: 'UI component' },
      { id: 'site-scrolltide-shaders', name: 'Scrolltide Shaders', url: 'https://scrolltide.co/shaders', description: '200+ Animated shader backgrounds', category: 'Launch video' },
      { id: 'site-evilcharts', name: 'EvilCharts', url: 'https://evilcharts.com', description: 'Customizable chart components', category: 'UI component' },
      { id: 'site-curations', name: 'Curations Supply', url: 'https://curations.supply', description: 'Curated design library', category: 'Landing page' },
      { id: 'site-landinglove', name: 'Landing.love', url: 'https://landing.love', description: 'Animated landing pages inspiration', category: 'Landing page' },
      { id: 'site-landbook', name: 'Land-book', url: 'https://land-book.com', description: 'Landing page inspiration gallery', category: 'Landing page' },
      { id: 'site-saaspo', name: 'SaaSpo', url: 'https://saaspo.com', description: 'SaaS website inspiration', category: 'SaaS' },
      { id: 'site-60fps', name: '60fps.design', url: 'https://60fps.design', description: 'UI animation & micro-interaction gallery', category: 'Launch video' },
      { id: 'site-mobbin', name: 'Mobbin', url: 'https://mobbin.com', description: 'Mobile & web app UI patterns', category: 'Mobile app' },
      { id: 'site-sleek', name: 'Sleek Design', url: 'https://sleek.design', description: 'AI mobile app design inspiration', category: 'Mobile app' },
      { id: 'site-rebrand', name: 'Rebrand Gallery', url: 'https://rebrand.gallery', description: 'Brand identity & rebrand inspiration', category: 'Branding' },
      { id: 'site-uncut', name: 'Uncut.wtf', url: 'https://uncut.wtf', description: 'Free contemporary typefaces & fonts', category: 'Branding' },
      { id: 'site-compgallery', name: 'Component Gallery', url: 'https://component.gallery', description: 'Design systems & component index', category: 'UI component' },
      { id: 'site-neaticons', name: 'NeatIcons', url: 'https://neaticons.com', description: 'Clean UI icon set', category: 'Illustration' },
      { id: 'site-phosphor', name: 'Phosphor Icons', url: 'https://phosphoricons.com', description: 'Flexible icon family', category: 'Illustration' },
      { id: 'site-lucide', name: 'Lucide', url: 'https://lucide.dev', description: 'Open-source icon library', category: 'Illustration' },
      { id: 'site-tabler', name: 'Tabler Icons', url: 'https://tabler.io/icons', description: 'Free pixel-perfect SVG icons', category: 'Illustration' },
      { id: 'site-iconoir', name: 'Iconoir', url: 'https://iconoir.com', description: 'Open-source SVG icon collection', category: 'Illustration' },
      { id: 'site-hugeicons', name: 'Hugeicons', url: 'https://hugeicons.com', description: 'Modern UI icon library', category: 'Illustration' },
      { id: 'site-heroicons', name: 'Heroicons', url: 'https://heroicons.com', description: 'Hand-crafted SVG icons by Tailwind', category: 'Illustration' },
      { id: 'site-slidshift', name: 'Slidshift', url: 'https://slidshift.com', description: 'Slide & motion design inspiration', category: 'Launch video' },
      { id: 'site-shotreel', name: 'Shotreel', url: 'https://shotreel.app', description: 'Launch videos & product reels', category: 'Launch video' },
      { id: 'site-djectstudio', name: 'Dject Studio', url: 'https://djectstudio.com', description: 'Design studio & visual direction', category: 'Branding' },
      { id: 'site-refero', name: 'Refero Design', url: 'https://refero.design', description: 'Real-world web & iOS UI screens', category: 'UI component' },
      { id: 'site-movin', name: 'Movin Design', url: 'https://movin.design', description: 'Motion & animation design directory', category: 'Launch video' },
      { id: 'site-memorables', name: 'Memorables', url: 'https://memorabl.es', description: 'Memorable web & brand inspiration', category: 'Landing page' },
      { id: 'site-logosystem', name: 'LogoSystem', url: 'https://logosystem.co', description: 'Logo & brand identity archive', category: 'Branding' },
      { id: 'site-svgl', name: 'SVGL', url: 'https://svgl.app', description: 'Beautiful SVG brand & tech logos', category: 'Illustration' },
      { id: 'site-runeicons', name: 'RuneIcons', url: 'https://runeicons.com', description: 'Modern icon library & SVG collection', category: 'Illustration' },
      { id: 'site-marked', name: 'Marked.dev', url: 'https://marked.dev', description: 'Curated developer & UI design resources', category: 'UI component' },
      { id: 'site-uistacks', name: 'UIStacks', url: 'https://uistacks.dev', description: 'UI stacks & component inspiration', category: 'UI component' },
      { id: 'site-inspora', name: 'Inspora', url: 'https://inspora.design', description: 'Curated web & UI design inspiration', category: 'Landing page' },
      { id: 'site-beui', name: 'BeUI', url: 'https://beui.dev', description: 'UI components & design library', category: 'UI component' },
      { id: 'site-jiggicons', name: 'Jiggicons', url: 'https://jiggicons.com', description: 'Animated & interactive UI icons', category: 'Illustration' },
      { id: 'site-uiland', name: 'UILand', url: 'https://uiland.design/explore', description: 'African & global mobile/web app UI patterns', category: 'Mobile app' },
      { id: 'site-bestx', name: 'Best Designs on X', url: 'https://bestdesignsonx.com', description: 'Top UI & product designs curated from X', category: 'UI component' },
      { id: 'site-grainient', name: 'Grainient Supply', url: 'https://grainient.supply', description: 'Animated gradients and shader tool', category: 'Launch video' },
      { id: 'site-aligncanvas', name: 'AlignCanvas', url: 'https://aligncanvas.com', description: 'Motion design tool embedded in real-time', category: 'Launch video' },
      { id: 'site-gather', name: 'Gather', url: 'https://gather.be-of-dao.com', description: 'Dither + particle animation tool', category: 'Launch video' },
      { id: 'site-reactdrops', name: 'ReactDrops', url: 'https://reactdrops.dev', description: 'React shader tool & components', category: 'UI component' },
      { id: 'site-bookofshapes', name: 'Book of Shapes', url: 'https://bookofshapes.com', description: 'Minimal generative customizable SVG patterns', category: 'Illustration' },
      { id: 'site-featuredclub', name: 'Featured.club', url: 'https://featured.club', description: 'Curated inspirational websites and design', category: 'Landing page' },
      { id: 'site-shadcnblocks', name: 'Shadcnblocks', url: 'https://www.shadcnblocks.com', description: 'Hundreds of blocks and templates for shadcn/ui', category: 'UI component' },
      { id: 'site-spectrumui', name: 'Spectrum UI', url: 'https://ui.spectrumhq.in', description: '250+ React/Tailwind components & blocks', category: 'UI component' },
      { id: 'site-cossui', name: 'Coss UI', url: 'https://coss.com/ui/docs/components/preview-card', description: 'Open-source React components via shadcn', category: 'UI component' },
      { id: 'site-devsloka', name: 'Devsloka UI', url: 'https://ui.devsloka.in', description: '79+ animated Tailwind + Motion components', category: 'UI component' },
      { id: 'site-uploadcn', name: 'Uploadcn', url: 'https://uploadcn.dev', description: 'Animated shadcn file upload components', category: 'UI component' },
      { id: 'site-audiocn', name: 'Audiocn', url: 'https://audiocn.dev', description: '25 shadcn audio player & visualizer components', category: 'UI component' },
      { id: 'site-organui', name: 'OrganUI', url: 'https://organui.com', description: 'Healthcare-focused shadcn registry', category: 'UI component' },
      { id: 'site-shoogle', name: 'Shoogle Directory', url: 'https://shoogle.dev/directory', description: 'Directory of shadcn registries', category: 'UI component' },
      { id: 'site-mdxgraphs', name: 'MDX Graphs', url: 'https://mdx-graphs.kshv.me/docs', description: '20 chart, table, and diagram components', category: 'UI component' },
      { id: 'site-bklit', name: 'Bklit Components', url: 'https://bklit.com/docs/components', description: 'Open-source charts & preview cards', category: 'UI component' },
      { id: 'site-uiarc', name: 'UI Arc', url: 'https://uiarc.dev', description: 'Curated UI components', category: 'UI component' },
      { id: 'site-scrolltide-ui', name: 'Scrolltide UI', url: 'https://scrolltide.co/ui', description: 'Scrolltide UI library', category: 'UI component' },
      { id: 'site-beautifului', name: 'BeautifulUI', url: 'https://www.beautifului.dev', description: 'Modern UI components', category: 'UI component' },
      { id: 'site-rareui', name: 'RareUI', url: 'https://rareui.com', description: 'Rare & expressive UI components', category: 'UI component' },
      { id: 'site-canvasui', name: 'Canvas UI', url: 'https://canvasui.dev', description: 'Canvas-powered UI components', category: 'UI component' },
      { id: 'site-pinionui', name: 'Pinion UI', url: 'https://pinion-ui.dev/en', description: 'Clean React UI components', category: 'UI component' },
      { id: 'site-kumoui', name: 'Kumo UI', url: 'https://kumo-ui.com', description: 'Zero-runtime UI component library', category: 'UI component' },
      { id: 'site-discreteui', name: 'DiscreteUI', url: 'https://discreteui.com', description: 'Minimalist UI components', category: 'UI component' },
      { id: 'site-typeui', name: 'TypeUI', url: 'https://typeui.sh', description: 'Typed React UI components', category: 'UI component' },
      { id: 'site-microkit', name: 'Microkit', url: 'https://microkit.co', description: 'UI micro-interactions library', category: 'Launch video' },
      { id: 'site-eldoraui', name: 'Eldora UI', url: 'https://eldoraui.site', description: 'Animated React & Tailwind components', category: 'UI component' },
      { id: 'site-originui', name: 'Origin UI', url: 'https://originui.com', description: 'Copy-paste Tailwind & React components', category: 'UI component' },
      { id: 'site-untitledui', name: 'Untitled UI', url: 'https://www.untitledui.com', description: 'UI kit & React design system', category: 'UI component' },
      { id: 'site-flyonui', name: 'FlyonUI', url: 'https://flyonui.com', description: 'Tailwind CSS component library', category: 'UI component' },
      { id: 'site-uiverse', name: 'Uiverse', url: 'https://uiverse.io', description: 'Open-source community UI elements', category: 'UI component' },
      { id: 'site-landdding', name: 'Landdding', url: 'https://landdding.com', description: 'Landing page design gallery', category: 'Landing page' },
      { id: 'site-landingfolio', name: 'Landingfolio', url: 'https://www.landingfolio.com', description: 'Landing pages & section inspiration', category: 'Landing page' },
      { id: 'site-supahero', name: 'Supahero', url: 'https://supahero.io', description: 'Hero section design gallery', category: 'Landing page' },
      { id: 'site-navbargallery', name: 'Navbar Gallery', url: 'https://navbar.gallery', description: 'Website navigation bar inspiration', category: 'UI component' },
      { id: 'site-footerdesign', name: 'Footer Design', url: 'https://www.footer.design', description: 'Curated website footers', category: 'UI component' },
      { id: 'site-ctagallery', name: 'CTA Gallery', url: 'https://cta.gallery', description: 'Call-to-action section inspiration', category: 'UI component' },
      { id: 'site-404s', name: '404s Design', url: 'https://404s.design', description: 'Creative 404 error pages', category: 'Landing page' },
      { id: 'site-loadmore', name: 'Loadmo.re', url: 'https://loadmo.re', description: 'Loading screens & preloader animations', category: 'Launch video' },
      { id: 'site-landerblocks', name: 'Lander Blocks', url: 'https://blocks.lander.studio', description: 'Landing page UI blocks', category: 'Landing page' },
      { id: 'site-tweakcn', name: 'Tweakcn', url: 'https://tweakcn.com', description: 'Visual theme editor for shadcn/ui', category: 'UI component' },
      { id: 'site-devault', name: 'Devault Design', url: 'https://devault.design', description: '390K+ real product UI screens', category: 'UI component' },
      { id: 'site-recentdesign', name: 'Recent Design', url: 'https://recent.design', description: 'Fresh curated product & web design', category: 'Landing page' },
      { id: 'site-appshot', name: 'AppShot Gallery', url: 'https://www.appshot.gallery', description: 'App Store & mobile UI screenshots', category: 'Mobile app' },
      { id: 'site-collectui', name: 'Collect UI', url: 'https://collectui.com', description: 'Daily UI design inspiration', category: 'UI component' },
      { id: 'site-wellmade', name: 'Wellmade', url: 'https://wellmade.fyi', description: 'Curated craft & product websites', category: 'Landing page' },
      { id: 'site-wonderlist', name: 'Wonderlist Design', url: 'https://wonderlist.design', description: 'Design resources directory', category: 'Landing page' },
      { id: 'site-reelfolio', name: 'Reelfolio', url: 'https://reelfolio.io', description: 'Design portfolios & motion reels', category: 'Launch video' },
      { id: 'site-backgroundssupply', name: 'Backgrounds Supply', url: 'https://backgrounds.supply', description: 'Textures & abstract backgrounds', category: 'Illustration' },
      { id: 'site-motionindesign', name: 'Motion in Design', url: 'https://motionin.design', description: 'Motion design inspiration', category: 'Launch video' },
      { id: 'site-motionsites', name: 'MotionSites', url: 'https://motionsites.ai', description: 'Animated websites & motion kits', category: 'Launch video' },
      { id: 'site-logotouse', name: 'LogoToUse', url: 'https://logotouse.com', description: 'Free vector logos for prototypes', category: 'Branding' },
      { id: 'site-fontinlogo', name: 'FontInLogo', url: 'https://fontinlogo.com', description: 'Fonts used in famous logos', category: 'Branding' },
      { id: 'site-fontshare', name: 'Fontshare', url: 'https://fontshare.com', description: 'Free quality fonts by ITF', category: 'Branding' },
      { id: 'site-iconly', name: 'Iconly', url: 'https://iconly.design', description: 'Essential UI icon pack', category: 'Illustration' },
      { id: 'site-iconmuseum', name: 'Icon Museum', url: 'https://icon.museum', description: 'Curated app icon gallery', category: 'Illustration' },
      { id: 'site-ogfolio', name: 'OGfolio', url: 'https://ogfolio.com', description: 'OpenGraph & social preview inspiration', category: 'Branding' },
      { id: 'site-saasinterface', name: 'SaaS Interface', url: 'https://saasinterface.com/pricing/', description: 'SaaS UI & pricing page inspiration', category: 'SaaS' },
      { id: 'site-pageflows', name: 'Page Flows', url: 'https://pageflows.com/web/', description: 'User flow recordings & web UX patterns', category: 'Mobile app' },
      { id: 'site-peppermint', name: 'Peppermint', url: 'https://peppermint.global/', description: 'Curated web & brand design', category: 'Landing page' },
      { id: 'site-seesaw', name: 'SEESAW', url: 'https://www.seesaw.website/', description: 'Best of the web design inspiration', category: 'Landing page' },
      { id: 'site-desengs', name: 'DesEngs', url: 'https://desengs.com/', description: 'Resources for design engineers', category: 'UI component' },
      { id: 'site-oneprompt', name: 'OnePromptDesign', url: 'https://onepromptdesign.com/', description: 'AI image & UI prompts for designers', category: 'Landing page' },
      { id: 'site-referostyles', name: 'Refero Styles', url: 'https://styles.refero.design/', description: 'DESIGN.md examples & UI styles', category: 'UI component' },
      { id: 'site-awwwards', name: 'Awwwards', url: 'https://www.awwwards.com/', description: 'Website awards & best web design trends', category: 'Landing page' },
      { id: 'site-oversight', name: 'Oversight Supply', url: 'https://supply.madebyoversight.com/components', description: 'React components for dashboards & AI products', category: 'UI component' },
      { id: 'site-2no', name: '2no.', url: 'https://2nd-no.com/app/numbers', description: 'Number & UI design inspiration', category: 'UI component' },
      { id: 'site-centralicons', name: 'Central Icon System', url: 'https://centralicons.com/', description: 'Crisp icon system for modern apps', category: 'Illustration' },
      { id: 'site-daisyui', name: 'daisyUI', url: 'https://daisyui.com/components/', description: 'MIT-licensed Tailwind CSS UI components', category: 'UI component' },
      { id: 'site-iconify', name: 'Iconify', url: 'https://iconify.design', description: 'Unified open-source SVG icon framework (200+ sets)', category: 'Illustration' },
      { id: 'site-meltkit', name: 'Meltkit', url: 'https://meltkit.com', description: 'Animated backgrounds for web and video', category: 'Launch video' },
      { id: 'site-filmagic', name: 'Filmagic', url: 'https://filmagic.app', description: 'Paste your product URL and get a launch video', category: 'Launch video' },
      { id: 'site-sortui', name: 'SortUI', url: 'https://sortui.dev', description: 'Figma kits and shadcn React components', category: 'UI component' },
      { id: 'site-getartcraft', name: 'Artcraft', url: 'https://getartcraft.com', description: 'Open-source AI studio & 13 free Adobe-style apps', category: 'Illustration' },
      { id: 'site-runcandor', name: 'Candor', url: 'https://runcandor.com', description: 'User research with synthetic users', category: 'SaaS' },
      { id: 'site-brandfetch', name: 'Brandfetch', url: 'https://brandfetch.com', description: 'Any brand logo, colors, and fonts in one click', category: 'Branding' },
      { id: 'site-bravemark', name: 'Bravemark', url: 'https://bravemark.co', description: 'Turn brand guidelines into a live website', category: 'Branding' },
      { id: 'site-brandbird', name: 'BrandBird', url: 'https://brandbird.app', description: 'Turn screenshots into branded social posts', category: 'Branding' },
      { id: 'site-artboardstudio', name: 'Artboard Studio', url: 'https://artboard.studio', description: 'Interactive mockups & visual design tool', category: 'Illustration' },
      { id: 'site-outclass', name: 'Outclass', url: 'https://outclass.design', description: 'Curated UI design references & taste for agents', category: 'UI component' },
      { id: 'site-thinkui', name: 'ThinkUI', url: 'https://thinkui.xyz', description: '1,483+ real UI screenshots & design references', category: 'UI component' },
    ],
    mcps: [
      {
        id: 'mcp-designmedia',
        name: 'DesignMedia Local MCP',
        transport: 'stdio',
        command: 'node mcp/designmedia-mcp.js',
        description: 'Search your local vault, collections, wrap links, and add design notes.',
        builtin: true,
      },
      {
        id: 'mcp-monid',
        name: 'Monid MCP',
        transport: 'http',
        url: 'https://mcp.monid.ai/v1',
        description: 'Hundreds of data & scraping tools behind one OAuth MCP endpoint.',
        builtin: false,
      },
      {
        id: 'mcp-21st',
        name: '21st.dev Magic MCP',
        transport: 'http',
        url: 'https://21st.dev',
        description: 'Search and install React/Tailwind components directly in your IDE.',
        builtin: false,
      },
      {
        id: 'mcp-mobbin',
        name: 'Mobbin MCP',
        transport: 'http',
        url: 'https://mobbin.com/mcp',
        description: 'Official Mobbin MCP for real-world mobile & web UX patterns.',
        builtin: false,
      },
      {
        id: 'mcp-60fps',
        name: '60fps Design MCP',
        transport: 'http',
        url: 'https://60fps.design/mcp',
        description: 'UI animation and micro-interaction references MCP.',
        builtin: false,
      },
      {
        id: 'mcp-thinkui',
        name: 'ThinkUI MCP',
        transport: 'http',
        url: 'https://thinkui.xyz',
        description: 'MCP server with 1,483+ real UI screenshots.',
        builtin: false,
      },
      {
        id: 'mcp-postsdesign',
        name: 'Posts Design MCP',
        transport: 'stdio',
        command: 'npx -y github:posts-design/mcp',
        description: 'Design inspiration MCP server from GitHub.',
        builtin: false,
      },
      {
        id: 'mcp-figma',
        name: 'Figma Context MCP',
        transport: 'stdio',
        command: 'npx -y figma-developer-mcp',
        description: 'Connect Figma files & layout context directly to your AI agent.',
        builtin: false,
      },
    ],
    prompts: [
      {
        id: 'prompt-hero-dark',
        title: 'Dark SaaS Hero Section',
        category: 'Landing page',
        content:
          'Design a high-contrast dark SaaS hero section (#0c0c0f background, 1px rgba(255,255,255,0.08) borders, crisp geometric sans-serif typography, single electric blue CTA, and subtle ambient radial glow).',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'prompt-bento-ui',
        title: 'Interactive Bento Grid',
        category: 'UI component',
        content:
          'Build a 3-column responsive bento grid with smooth hover border transitions, subtle micro-interactions, and clean monospace metadata labels.',
        createdAt: new Date().toISOString(),
      },
    ],
    xBookmarks: getDefaultXBookmarksState(),
    projects: [],
    items: [
      {
        id: uuidv4(),
        type: 'note',
        title: 'Welcome to DesignMedia',
        description:
          'Your personal localhost visual vault. Press Ctrl+V anywhere to paste screenshots, drag & drop files/folders, or paste any X, YouTube, Dribbble, or web link to wrap and cache it locally.',
        sourceUrl: '',
        platform: 'local',
        category: 'UI Component',
        tags: ['local-first', 'vault', 'shortcuts', 'obsidian-dark'],
        palette: ['#050505', '#2b7fff', '#5b9bff', '#141418', '#ffffff'],
        collectionId: 'col-ui',
        favorite: true,
        localFile: '',
        mediaUrl: '',
        mediaType: 'note',
        notes: 'Tip: Click any color swatch in the inspector to copy its hex code.',
        aiSource: 'local-system',
        createdAt: new Date().toISOString(),
      },
    ],
  };
}

function readDb() {
  if (dbCache) return dbCache;
  ensureDirs();
  if (!fs.existsSync(DB_PATH)) {
    dbCache = getDefaultData();
    if (Array.isArray(dbCache.items)) {
      for (const it of dbCache.items) {
        if (!it.properties || Object.keys(it.properties).length === 0) {
          ensureItemProperties(it);
        }
      }
    }
    atomicWriteJsonSync(DB_PATH, dbCache);
    return dbCache;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    dbCache = JSON.parse(raw);
    let migrated = false;
    if (!dbCache.settings || typeof dbCache.settings !== 'object') {
      dbCache.settings = getDefaultData().settings;
      migrated = true;
    }
    if (!Array.isArray(dbCache.collections)) {
      dbCache.collections = getDefaultData().collections;
      migrated = true;
    }
    if (!Array.isArray(dbCache.items)) {
      dbCache.items = [];
      migrated = true;
    }
    if (!Array.isArray(dbCache.sites)) {
      dbCache.sites = getDefaultData().sites;
      migrated = true;
    } else {
      const defaults = getDefaultData().sites;
      const existingIds = new Set(dbCache.sites.map((s) => s.id));
      for (const s of defaults) {
        if (!existingIds.has(s.id)) {
          dbCache.sites.push(s);
          migrated = true;
        }
      }
    }
    if (!Array.isArray(dbCache.mcps)) {
      dbCache.mcps = getDefaultData().mcps;
      migrated = true;
    } else {
      const defMcps = getDefaultData().mcps;
      const existingMcpIds = new Set(dbCache.mcps.map((m) => m.id));
      for (const m of defMcps) {
        if (!existingMcpIds.has(m.id)) {
          dbCache.mcps.push(m);
          migrated = true;
        }
      }
    }
    if (!Array.isArray(dbCache.prompts)) {
      dbCache.prompts = getDefaultData().prompts;
      migrated = true;
    }
    if (!dbCache.xBookmarks || typeof dbCache.xBookmarks !== 'object') {
      dbCache.xBookmarks = getDefaultXBookmarksState();
      migrated = true;
    } else {
      const defXb = getDefaultXBookmarksState();
      if (!Array.isArray(dbCache.xBookmarks.inbox)) {
        dbCache.xBookmarks.inbox = [];
        migrated = true;
      }
      if (!Array.isArray(dbCache.xBookmarks.recentAutoImported)) {
        dbCache.xBookmarks.recentAutoImported = [];
        migrated = true;
      }
      if (!Array.isArray(dbCache.xBookmarks.processedIds)) {
        dbCache.xBookmarks.processedIds = [];
        migrated = true;
      }
      dbCache.xBookmarks.settings = { ...defXb.settings, ...(dbCache.xBookmarks.settings || {}) };
    }
    if (!Array.isArray(dbCache.projects)) {
      dbCache.projects = [];
      migrated = true;
    }
    if (Array.isArray(dbCache.items)) {
      for (const it of dbCache.items) {
        if (!it.properties || Object.keys(it.properties).length === 0) {
          ensureItemProperties(it);
          migrated = true;
        }
      }
    }
    if (migrated) writeDb(dbCache);
    return dbCache;
  } catch (err) {
    console.error('Failed to read vault.json, backing up corrupt file before recovery:', err);
    try {
      if (fs.existsSync(DB_PATH)) {
        const backupPath = `${DB_PATH}.corrupt.${Date.now()}.bak`;
        fs.copyFileSync(DB_PATH, backupPath);
        console.error(`Corrupt vault.json backed up to: ${backupPath}`);
      }
    } catch (bakErr) {
      console.error('Failed to back up corrupt vault.json:', bakErr);
    }
    dbCache = getDefaultData();
    if (Array.isArray(dbCache.items)) {
      for (const it of dbCache.items) {
        if (!it.properties || Object.keys(it.properties).length === 0) {
          ensureItemProperties(it);
        }
      }
    }
    atomicWriteJsonSync(DB_PATH, dbCache);
    return dbCache;
  }
}

let writeTimer = null;
let dirty = false;

function writeDb(data) {
  dbCache = data;
  dirty = true;
  if (writeTimer) clearTimeout(writeTimer);
  // Coalesce rapid writes (e.g. bulk uploads) into a single serialized async atomic write
  writeTimer = setTimeout(() => {
    writeTimer = null;
    dirty = false;
    ensureDirs();
    atomicWriteJson(DB_PATH, dbCache).catch((err) =>
      console.error('Failed to persist vault.json:', err)
    );
  }, 50);
}

function flushDbSync() {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (dirty && dbCache) {
    dirty = false;
    ensureDirs();
    atomicWriteJsonSync(DB_PATH, dbCache);
  }
}

function resetDbCache() {
  flushDbSync();
  dbCache = null;
}

module.exports = {
  DATA_DIR,
  UPLOADS_DIR,
  DB_PATH,
  ensureDirs,
  readDb,
  writeDb,
  flushDbSync,
  resetDbCache,
  atomicWriteJson,
  atomicWriteJsonSync,
};

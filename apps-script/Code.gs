/**
 * COLLEGE PRODUCTS: PANGIA v2 BACKEND
 *
 * A JSON API for the Pangia front end at https://pangia.collegeproducts.com
 *
 * DEPLOYMENT (Deploy > Manage deployments > Edit > New version):
 *   Execute as: Me
 *   Who has access: Anyone
 * "Anyone" is required so the front end can call this from its own web
 * address. It is still locked down: every request must carry a Google
 * ID token from Google Sign-In, which is verified below, and the person's
 * role and school scope come only from the Users & Roles sheet.
 *
 * ONE-TIME SETUP: run setupPangiaV2() once from the editor.
 *
 * SCRIPT PROPERTIES (Project Settings > Script Properties):
 *   FOLDER_ID                  Pangia Drive folder (already set)
 *   CM_LOG_FOLDER_ID           CM Log folder (already set)
 *   DELIVERY_LOG_FOLDER_ID     Delivery Log folder (optional)
 *   COLLECTION_LOG_FOLDER_ID   Collection Log folder (optional)
 */

const CONFIG = {
  CLIENT_ID: '645747071160-hlfttc5cr7c7pvtomcckqigkt2glqd3i.apps.googleusercontent.com',
  APP_URL: 'https://pangia.collegeproducts.com',
  USERS_SHEET_NAME: 'Pangia - Users & Roles',
  CONTRACTS_SHEET_NAME: 'Pangia - Contracts',
  DATA_SHEET_NAME: 'Pangia - Data',
  SNAPSHOT_FILE_NAME: 'pangia-snapshot.json',
  INVENTORY_SHEET_ID: '1k8g-hFXjcr8tolvgUcy7UNhDj0k0a51R7acQ1cjiRKE',
  INVENTORY_GID: 1506211404,
  INVENTORY_DASHBOARD_URL: 'https://script.google.com/macros/s/AKfycbwetFC6V20FhFwiVp20gGoD-oMQBZVgTblnIFCaw08ZwgtEL6gt4MsHa3PMXQjv1z_o/exec',
  CM_STATUS_COL: 12,
  CM_KEY_COL: 21,
  RENEWAL_WINDOW_DAYS: 90,
  REMINDER_DAYS: [60, 30],
  // Test or retired schools to keep out of Pangia (matched loosely by name)
  HIDDEN_SCHOOLS: ['acsfvt']
};

// Internal teams see every school unless a School Scope is set for them.
const TEAM_ROLES = ['Customer Success', 'Sales', 'Finance', 'On-Field'];
const ROLES = ['Manager'].concat(TEAM_ROLES, ['Campus Manager', 'School Admin']);

/**
 * What each role can see and do. Managers can do everything.
 *   directory        every school, the Schools page and health scores
 *   contacts         the Contacts page        contacts.edit    add and edit contacts
 *   contacts.review  review notes on contacts
 *   logs             CM, Delivery and Collection Log links
 *   map              the Map
 *   contract.dates   contract start and end   contract.docs    contract PDFs and periods
 *   listing          website listing notes    pricing          pricing table
 *   storage          storage locations        storage.cost     monthly storage rates
 *   storage.access   gate codes, padlocks, account logins
 *   storage.edit     add and edit storage locations
 *   assets           the Asset Library          assets.edit      add and edit library files
 *   finance          invoices, billing terms, tax exemptions and the Finance pages
 */
const CAPS = {
  'Manager': ['*'],
  'Customer Success': ['directory', 'contacts', 'contacts.edit', 'contacts.review', 'logs', 'map', 'contract.dates', 'listing', 'pricing', 'assets', 'inventory', 'onboarding'],
  'Sales': ['directory', 'contacts', 'contacts.edit', 'contacts.review', 'map', 'contract.dates', 'contract.docs', 'listing', 'pricing', 'assets', 'inventory', 'onboarding'],
  'Finance': ['directory', 'contacts', 'map', 'contract.dates', 'contract.docs', 'pricing', 'storage', 'storage.cost', 'assets', 'finance', 'inventory', 'onboarding'],
  'On-Field': ['directory', 'contacts', 'logs', 'map', 'pricing', 'storage', 'storage.cost', 'storage.access', 'storage.edit', 'assets', 'inventory', 'inventory.edit', 'onboarding'],
  'Campus Manager': ['contacts', 'logs', 'map', 'pricing', 'storage', 'storage.access', 'assets'],
  'School Admin': ['pricing']
};

function can_(user, cap) {
  const caps = CAPS[user.role] || [];
  return caps.indexOf('*') !== -1 || caps.indexOf(cap) !== -1;
}

function capsFor_(user) {
  const all = ['directory', 'contacts', 'contacts.edit', 'contacts.review', 'logs', 'map', 'contract.dates', 'contract.docs', 'listing', 'pricing', 'storage', 'storage.cost', 'storage.access', 'storage.edit', 'assets', 'assets.edit', 'finance', 'inventory', 'inventory.edit', 'onboarding'];
  return all.filter(cap => can_(user, cap));
}

// Fields School Admins (and Managers) can edit on the Registered Info tab.
const REG_FIELDS = [
  { key: 'office', label: 'Office name', max: 200 },
  { key: 'contact', label: 'Primary contact', max: 120 },
  { key: 'title', label: 'Title', max: 120 },
  { key: 'email', label: 'Email', max: 200, type: 'email' },
  { key: 'phone', label: 'Phone', max: 40 },
  { key: 'address', label: 'Mailing address for print materials', max: 400 },
  { key: 'moveIn', label: 'Fall move-in', max: 10, type: 'date' },
  { key: 'moveOut', label: 'Spring move-out', max: 10, type: 'date' },
  { key: 'notes', label: 'Notes for College Products', max: 1500 }
];

// Contract fields whose edits are kept in the History tab.
const CONTRACT_FIELDS = [
  { key: 'contract:start', label: 'Contract start', col: 2 },
  { key: 'contract:end', label: 'Contract end', col: 3 },
  { key: 'contract:pdf', label: 'Contract PDF link', col: 4 },
  { key: 'contract:type', label: 'Contract type', col: 5 },
  { key: 'contract:note', label: 'Contract note', col: 6 }
];

// School contacts. Pangia is the source of truth after the one-time import.
const CONTACT_ROLES = ['Primary', 'Secondary', 'Housing', 'Billing', 'Other'];
const CONTACT_FIELDS = [
  { key: 'role', label: 'Role', col: 3, max: 20 },
  { key: 'name', label: 'Name', col: 4, max: 120 },
  { key: 'title', label: 'Title', col: 5, max: 160 },
  { key: 'email', label: 'Email', col: 6, max: 200 },
  { key: 'phone', label: 'Phone', col: 7, max: 60 },
  { key: 'status', label: 'Status', col: 8, max: 10 },
  { key: 'review', label: 'Review note', col: 9, max: 300 }
];

// Reference tabs filled from the Partner Schools Master workbook.
const MASTER_TABS = {
  'Contacts': ['Id', 'School', 'Role', 'Name', 'Title / Dept', 'Email', 'Phone', 'Status', 'Review', 'Updated At', 'Updated By'],
  'School Profile': ['School', 'Partner Status', 'Code', 'Products Offered', 'Service Details', 'Service Requirements', 'School Regulations',
    'Website', 'Housing Page', 'CP Listing Page', 'Listing Notes', 'Attention', 'Address 1', 'Address 2', 'City', 'State', 'ZIP',
    'Rack Card in Stock', 'Poster in Stock', 'Rack Card Shipped', 'Poster Shipped'],
  'Pricing': ['School', 'Product', 'Regular Price', 'Early Bird Price', 'Service Notes'],
  'Dorms': ['School', 'Residence Hall'],
  'Data Flags': ['School', 'Area', 'Issue', 'Action'],
  'Storage': ['Id', 'School', 'Type', 'Company', 'Address', 'City', 'State', 'ZIP', 'Size', 'Monthly Rate', 'Unit', 'Gate Code', 'Padlock',
    'Contact', 'Website', 'Account Email', 'Account Login', 'Notes', 'Status', 'Lat', 'Lng', 'Updated At', 'Updated By'],
  'Locations': ['School', 'Program', 'Address', 'City', 'State', 'ZIP', 'Lat', 'Lng', 'Geocoded From'],
  'Assets': ['Id', 'Title', 'Category', 'Audience', 'Product', 'Format', 'Source', 'URL', 'Description', 'Access', 'Tags', 'Status',
    'Added At', 'Added By', 'Updated At', 'Drive File Id'],
  'Asset Folders': ['Folder Link or ID', 'Category', 'Audience', 'Access', 'Note'],
  'Billing Terms': ['Id', 'Contract Key', 'School', 'Contract Start', 'Contract End', 'Amount', 'Frequency', 'First Bill Date', 'Terms',
    'Item', 'PO Number', 'Memo', 'Updated At', 'Updated By'],
  'Billing Customers': ['School', 'QuickBooks Name', 'Bill To Name', 'Bill To Email', 'Default Terms', 'Updated At'],
  'Invoices': ['Id', 'Ref', 'School', 'Customer', 'Type', 'PO Number', 'Invoice Date', 'Due Date', 'Terms', 'Lines', 'Subtotal', 'Taxable',
    'Tax Rate', 'Tax', 'Total', 'Status', 'QuickBooks Number', 'Sent At', 'Paid At', 'Memo', 'Period', 'Terms Id', 'Created At', 'Created By', 'Updated At'],
  'Tax Exemptions': ['Id', 'School', 'State', 'Status', 'Certificate Link', 'Exemption Number', 'Expires', 'Notes', 'Updated At', 'Updated By'],
  'Sales Orders': ['Order ID', 'Number', 'Date', 'Status', 'State', 'City', 'ZIP', 'School', 'Items Net', 'Taxable Net', 'Shipping', 'Other Fees',
    'Discount', 'Tax', 'Total', 'Refunded', 'Refunded Tax', 'Modified', 'Email', 'University ID', 'Processing Fee', 'Tax Rate'],
  'School Tax': ['University ID', 'School', 'State', 'Tax Rate', 'Notes'],
  'Sales Lines': ['Order ID', 'Date', 'School', 'State', 'Product', 'Qty', 'Net', 'Tax', 'Term'],
  'Old Site Sales': ['Month', 'School', 'Product', 'Term', 'Qty'],
  'Onboarding': ['School', 'Item', 'Done', 'By', 'At', 'Note'],
  'Tax States': ['State', 'Registered', 'Frequency', 'Due Day', 'Notes'],
  'Tax Filing Log': ['Id', 'State', 'Period', 'Filed On', 'Amount Paid', 'Confirmation', 'Notes', 'By'],
  'Products': ['Id', 'Name', 'Category', 'Also Called', 'Active', 'Notes'],
  'Daily Stats': ['Date', 'Schools', 'Avg Health', 'Critical', 'In Stock', 'Ordered', 'Renewals 90', 'Web Orders', 'Web Revenue', 'Updated'],
  'Shipments': ['Id', 'Date', 'Type', 'Product Id', 'Qty', 'From', 'To', 'Reference', 'Notes', 'Source', 'Created At', 'Created By'],
  'Rental Moves': ['Id', 'Date', 'Type', 'Product Id', 'Qty', 'From', 'To', 'Reference', 'Notes', 'Source', 'Created At', 'Created By']
};

// WooCommerce order statuses that never count as sales.
const SCHOOL_TAX_SEED = [
  [1639, 'Arkansas Tech University', 'AR', 9],
  [1640, 'Clayton State University', 'GA', 8],
  [1641, 'Coe College', 'IA', 7],
  [1642, 'Cornell College', 'IA', 7],
  [1643, 'East Carolina University', 'NC', 7],
  [1644, 'Embry-Riddle Aeronautical University', 'FL', 6.5],
  [1645, 'Franklin Pierce University', 'NH', 0],
  [1646, 'Georgia College & State University', 'GA', 8],
  [1647, 'Graceland University', 'IA', 7],
  [1648, 'Wayland Baptist University', 'TX', 6.25],
  [1649, 'Hampton University', 'VA', 6],
  [1650, 'Hanover College', 'IN', 7],
  [1651, 'Madonna University', 'MI', 6],
  [1652, 'Manhattanville University', 'NY', 8.38],
  [1653, 'Harding University', 'AR', 7],
  [1654, 'Middle Georgia University - Cochran', 'GA', 8],
  [1655, 'Middle Georgia University - macon', 'GA', 8],
  [1656, 'Midland University', 'NE', 7],
  [1657, 'Newberry College', 'SC', 7.9],
  [1658, 'Gardner Webb University', 'NC', 4.75],
  [1659, 'Montana State University-Billings', 'MT', 0],
  [1660, 'Morningside University', 'IA', 7],
  [1661, 'Nebraska Wesleyan University', 'NE', 7.25],
  [1662, 'New England Institute of Technology', 'RI', 7],
  [1663, 'Northwest Missouri State University', 'MO', 9.11],
  [1664, 'Pepperdine University', 'CA', 10.25],
  [1665, 'Ripon College', 'WI', 5.5],
  [1666, 'Simpson College', 'IA', 7],
  [1667, 'Shippensburg University', 'PA', 6],
  [1668, 'Southwest Minnesota State University', 'MN', 7.38],
  [1669, 'St. Ambrose University', 'IA', 7],
  [1670, 'Texas A & M University - Galveston', 'TX', 8.25],
  [1671, 'Texas A & M University', 'TX', 8.25],
  [1672, 'Tufts University', 'MA', 6.25],
  [1673, 'Texas A & M University - Victoria', 'TX', 8.25],
  [1674, 'University of Louisville', 'KY', 6],
  [1675, 'University of Maine at Machias', 'ME', 5.5],
  [1676, 'University of Maine', 'ME', 5.5],
  [1677, 'University of Michigan', 'MI', 6],
  [1678, 'University of New England', 'ME', 5.5],
  [1679, 'University of North Carolina Chapel Hill', 'NC', 7.5],
  [1680, 'University of Northern Colorado', 'CO', 7.01],
  [1681, 'University of South Alabama', 'AL', 10],
  [1682, 'University of South Carolina Upstate', 'SC', 7],
  [1683, 'University of South Dakota', 'SD', 6.2],
  [1684, 'University of Utah', 'UT', 8.25],
  [1685, 'University of Wisconsin - Oshkosh', 'WI', 5],
  [1686, 'Univesity of Wisconsin- Eau Claire', 'WI', 5.5],
  [1687, 'Viterbo University', 'WI', 5.5],
  [1688, 'Wartburg College', 'IA', 7],
  [1689, 'Warren Wilson College', 'NC', 7],
  [2062, 'University of Central Missouri', 'MO', 9.49],
  [2566, 'Georgia Tech', 'GA', 8.9],
  // Former partners with orders on file. No University ID in WooCommerce, so they match by name. Rates unknown.
  ['old-msoe', 'Milwaukee School of Engineering', 'WI', ''],
  ['old-utk', 'University of Tennessee Knoxville', 'TN', ''],
  ['old-marshall', 'Marshall University', 'WV', ''],
  ['old-hampshire', 'Hampshire College', 'MA', ''],
  ['old-eku', 'Eastern Kentucky University', 'KY', ''],
  ['old-minot', 'Minot State University', 'ND', ''],
  ['old-adrian', 'Adrian College', 'MI', ''],
  ['old-mountmarty', 'Mount Marty University', 'SD', ''],
  ['old-clarkatlanta', 'Clark Atlanta University', 'GA', ''],
  ['old-tamucc', 'Texas A&M University - Corpus Christi', 'TX', ''],
  ['old-doane', 'Doane University', 'NE', '']
];
/** Other names the same school goes by on older orders. */
const SCHOOL_ALIASES = { 'universityofhoustonvictoria': '1673', 'saintambroseuniversity': '1669' };
const NON_SALE_STATUSES = ['pending', 'failed', 'cancelled', 'trash', 'checkout-draft', 'draft', 'auto-draft'];
const STATE_NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };

const BILL_FREQUENCIES = { 'Monthly': 1, 'Quarterly': 3, 'Per semester': 6, 'Annual': 12, 'One-time': 0 };
const PAYMENT_TERMS = { 'Due on receipt': 0, 'Net 15': 15, 'Net 30': 30, 'Net 45': 45, 'Net 60': 60 };
const INVOICE_STATUSES = ['Draft', 'Ready', 'In QuickBooks', 'Paid', 'Void'];
const EXEMPT_STATUSES = ['Exempt', 'Requested', 'Not exempt'];

// Asset Library options. Access is a list of roles; blank means everyone who can open the library.
const ASSET_CATEGORIES = ['Spec sheet', 'SOP', 'Marketing kit', 'Poster', 'Rack card', 'Email', 'Social', 'Logo', 'Presentation', 'Template', 'Training', 'Other'];
const ASSET_AUDIENCES = ['B2B', 'B2C', 'Internal'];

// Storage location fields, in sheet column order (col is 1-based). Access fields are hidden from most roles.
// Internal apps shown in the sidebar under "Apps". Add a line here to add an app. roles: who sees it ('*' for everyone but School Admins).
const INTERNAL_APPS = [
  { name: 'Collections app', url: 'https://collegeproducts.com/collections-app', icon: 'collection', roles: ['*'] },
  { name: 'CM Logs app', url: 'https://collegeproducts.com/cm-app', icon: 'cm', roles: ['*'] },
  { name: 'Website admin', url: 'https://collegeproducts.com/wp-admin', icon: 'globe', roles: ['Manager'] }
];

const STORAGE_TYPES = ['Self storage', 'On campus', 'Semi parking', 'Yard', 'Warehouse', 'Other'];
const STORAGE_FIELDS = [
  { key: 'type', label: 'Type', col: 3, max: 30 },
  { key: 'company', label: 'Company or place', col: 4, max: 160 },
  { key: 'address', label: 'Address', col: 5, max: 300 },
  { key: 'city', label: 'City', col: 6, max: 80 },
  { key: 'state', label: 'State', col: 7, max: 40 },
  { key: 'zip', label: 'ZIP', col: 8, max: 12 },
  { key: 'size', label: 'Size', col: 9, max: 80 },
  { key: 'rate', label: 'Monthly rate', col: 10, max: 20, cap: 'storage.cost' },
  { key: 'unit', label: 'Unit', col: 11, max: 80 },
  { key: 'gate', label: 'Gate code', col: 12, max: 60, cap: 'storage.access' },
  { key: 'padlock', label: 'Padlock', col: 13, max: 60, cap: 'storage.access' },
  { key: 'contact', label: 'Location contact', col: 14, max: 160 },
  { key: 'website', label: 'Website', col: 15, max: 300 },
  { key: 'accountEmail', label: 'Account email', col: 16, max: 200, cap: 'storage.access' },
  { key: 'accountLogin', label: 'Account login', col: 17, max: 200, cap: 'storage.access' },
  { key: 'notes', label: 'Notes', col: 18, max: 1000 },
  { key: 'status', label: 'Status', col: 19, max: 10 }
];

/* ------------------------------------------------------------------ */
/* HTTP entry points                                                   */
/* ------------------------------------------------------------------ */

function doGet() {
  return ContentService.createTextOutput('Pangia API is running.');
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'bad_request', message: 'The request could not be read.' });
  }

  try {
    const identity = verifyIdToken_(req.idToken);
    if (!identity) {
      return json_({ ok: false, error: 'auth_expired', message: 'Please sign in again.' });
    }
    const user = lookupUser_(identity.email);
    if (!user) {
      return json_({ ok: false, error: 'not_authorized', email: identity.email,
        message: 'This Google account is not set up in Pangia yet.' });
    }
    user.picture = identity.picture || '';

    const handlers = {
      bootstrap: apiBootstrap_,
      school: apiSchool_,
      saveRegisteredInfo: apiSaveRegisteredInfo_,
      undoChange: apiUndoChange_,
      addContract: apiAddContract_,
      updateContract: apiUpdateContract_,
      saveContact: apiSaveContact_,
      saveStorage: apiSaveStorage_,
      saveAsset: apiSaveAsset_,
      finance: apiFinance_,
      saveBillingTerms: apiSaveBillingTerms_,
      saveCustomer: apiSaveCustomer_,
      saveInvoice: apiSaveInvoice_,
      prepareLeaseInvoice: apiPrepareLeaseInvoice_,
      saveExemption: apiSaveExemption_,
      salesTax: apiSalesTax_,
      yearEnd: apiYearEnd_,
      syncSales: apiSyncSales_,
      saveTaxState: apiSaveTaxState_,
      logFiling: apiLogFiling_,
      inventory: apiInventory_,
      saveShipment: apiSaveShipment_,
      saveProduct: apiSaveProduct_,
      season: apiSeason_,
      restock: apiRestock_,
      onboarding: apiOnboarding_,
      saveOnboarding: apiSaveOnboarding_,
      refresh: apiRefresh_
    };
    const handler = handlers[req.action];
    if (!handler) return json_({ ok: false, error: 'bad_request', message: 'Unknown action.' });

    const data = handler(user, req.payload || {});
    return json_({ ok: true, data: data });
  } catch (err) {
    const msg = (err && err.userMessage) ? err.userMessage : 'Something went wrong. Please try again.';
    if (!(err && err.userMessage)) console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, error: 'server_error', message: msg });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function userError_(message) {
  const err = new Error(message);
  err.userMessage = message;
  return err;
}

/* ------------------------------------------------------------------ */
/* Authentication                                                      */
/* ------------------------------------------------------------------ */

/**
 * Verifies a Google Sign-In ID token with Google, checks it was issued
 * for Pangia's client ID, and returns the verified email. Results are
 * cached briefly so each click does not re-verify.
 */
function verifyIdToken_(token) {
  if (!token || typeof token !== 'string' || token.length > 4096) return null;

  const cache = CacheService.getScriptCache();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token);
  const key = 'tok_' + Utilities.base64EncodeWebSafe(digest).slice(0, 43);
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);

  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;

  const info = JSON.parse(res.getContentText());
  const issOk = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
  const expMs = Number(info.exp) * 1000;
  if (info.aud !== CONFIG.CLIENT_ID || !issOk || String(info.email_verified) !== 'true') return null;
  if (!expMs || expMs < Date.now()) return null;

  const identity = {
    email: String(info.email || '').trim().toLowerCase(),
    name: String(info.name || ''),
    picture: String(info.picture || '')
  };
  const ttl = Math.min(Math.floor((expMs - Date.now()) / 1000) - 30, 1800);
  if (ttl > 60) cache.put(key, JSON.stringify(identity), ttl);
  return identity;
}

function lookupUser_(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm) return null;
  const match = readUsers_().find(u => u.email === norm);
  if (!match || match.status !== 'Active' || ROLES.indexOf(match.role) === -1) return null;
  return { email: match.email, name: match.name || match.email, role: match.role, schoolScope: match.schoolScope };
}

function readUsers_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('users_v2');
  if (hit) return JSON.parse(hit);

  const files = pangiaFolder_().getFilesByName(CONFIG.USERS_SHEET_NAME);
  if (!files.hasNext()) return [];
  const sheet = SpreadsheetApp.openById(files.next().getId()).getSheets()[0];
  const last = sheet.getLastRow();
  if (last < 2) return [];

  const users = sheet.getRange(2, 1, last - 1, 5).getValues().map(r => ({
    email: String(r[0] || '').trim().toLowerCase(),
    name: String(r[1] || '').trim(),
    role: String(r[2] || '').trim(),
    schoolScope: String(r[3] || '').split(',').map(s => s.trim()).filter(Boolean),
    status: String(r[4] || '').trim()
  })).filter(u => u.email);

  cache.put('users_v2', JSON.stringify(users), 120);
  return users;
}

function pangiaFolder_() {
  const id = PropertiesService.getScriptProperties().getProperty('FOLDER_ID');
  if (!id) throw userError_('Pangia is not set up yet. Run setupPangiaV2() first.');
  return DriveApp.getFolderById(id);
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function normalize_(s) {
  return String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
}

function namesMatch_(a, b) {
  const x = normalize_(a);
  const y = normalize_(b);
  if (!x || !y) return false;
  return x === y || (x.length >= 4 && y.indexOf(x) !== -1) || (y.length >= 4 && x.indexOf(y) !== -1);
}

function inScope_(user, schoolName) {
  if (user.role === 'Manager') return true;
  if (TEAM_ROLES.indexOf(user.role) !== -1 && user.schoolScope.length === 0) return true;
  return user.schoolScope.some(s => namesMatch_(s, schoolName));
}

function iso_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString();
  return '';
}

function dateOnly_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(v || '').trim();
}

function num_(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  const n = Number(String(v || '').replace(/[^0-9.\-]/g, ''));
  return String(v).trim() !== '' && isFinite(n) ? n : null;
}

function cleanText_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max || 500);
}

function escapeHtml_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let dataSs_ = null;
function dataSpreadsheet_() {
  if (dataSs_) return dataSs_;
  const files = pangiaFolder_().getFilesByName(CONFIG.DATA_SHEET_NAME);
  if (!files.hasNext()) throw userError_('Pangia data sheet is missing. Run setupPangiaV2() first.');
  dataSs_ = SpreadsheetApp.openById(files.next().getId());
  return dataSs_;
}

/** Returns a tab of the Pangia data sheet, creating it with headers if needed. */
function ensureTab_(name, headers) {
  const ss = dataSpreadsheet_();
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers])
      .setBackground('#054D80').setFontColor('#ffffff').setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, sheet.getMaxRows(), headers.length).setNumberFormat('@');
  }
  return sheet;
}

function dataSheet_(tabName) {
  const ss = dataSpreadsheet_();
  const sheet = ss.getSheetByName(tabName);
  if (!sheet) throw userError_('Pangia data sheet is missing the "' + tabName + '" tab. Run setupPangiaV2() again.');
  return sheet;
}

/* ------------------------------------------------------------------ */
/* Snapshot: the directory every view is built from                    */
/* ------------------------------------------------------------------ */

/**
 * Reads every source once (CM Logs, inventory, contracts, Delivery and
 * Collection Log folders) and saves the result as one JSON file, so
 * page loads are instant. A trigger refreshes it every 15 minutes.
 */
function refreshSnapshot() {
  const snapshot = buildSnapshot_();
  const json = JSON.stringify(snapshot);
  const folder = pangiaFolder_();
  const existing = folder.getFilesByName(CONFIG.SNAPSHOT_FILE_NAME);
  if (existing.hasNext()) {
    existing.next().setContent(json);
  } else {
    folder.createFile(CONFIG.SNAPSHOT_FILE_NAME, json, MimeType.PLAIN_TEXT);
  }
  if (json.length < 95000) CacheService.getScriptCache().put('snapshot_v2', json, 1200);
  try { recordDailyStats_(snapshot); } catch (e) { console.warn('Daily stats failed: ' + e); }
  try { pushLogsToSupabase_(snapshot); } catch (e) { console.warn('Supabase log sync failed: ' + e); }
  return snapshot;
}

/**
 * Sends each school's log links and open CM task count to Supabase (the sync-logs function).
 * Needs two Script Properties: SUPABASE_LOGS_URL and SUPABASE_LOGS_SECRET. Skipped until both are set.
 */
function pushLogsToSupabase_(snapshot) {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('SUPABASE_LOGS_URL');
  const secret = props.getProperty('SUPABASE_LOGS_SECRET');
  if (!url || !secret) return null;
  const schools = (snapshot.schools || []).map(s => ({
    name: s.name, cm: s.cmLogUrl || '', delivery: s.deliveryLogUrl || '', collection: s.collectionLogUrl || '', openTasks: s.openTasks
  }));
  const res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ schools: schools }),
    headers: { 'x-pangia-secret': secret }, muteHttpExceptions: true
  });
  const out = res.getContentText().slice(0, 1000);
  if (res.getResponseCode() !== 200) throw new Error('sync-logs replied ' + res.getResponseCode() + ': ' + out);
  console.log('Supabase log sync: ' + out);
  return out;
}

/** Run once by hand after setup to test the Supabase log sync. */
function testSupabaseLogSync() {
  const out = pushLogsToSupabase_(getSnapshot_());
  console.log(out || 'Not set up yet: add SUPABASE_LOGS_URL and SUPABASE_LOGS_SECRET in Project Settings, Script Properties.');
}

/**
 * Logs in Pangia: the Google Sheets stay the master copy of the CM and Collection Logs.
 *   syncLogRows     copies every changed log to Supabase (the sync-log-rows function). Every 15 minutes.
 *   applyLogEdits   writes changes made in Pangia into the Sheets (the log-edits function). Every 5 minutes.
 * Both use the SUPABASE_LOGS_URL and SUPABASE_LOGS_SECRET Script Properties.
 * Run setupLogRowsSync() once to start both timers.
 */
function logsEndpoint_(name) {
  const props = PropertiesService.getScriptProperties();
  const base = props.getProperty('SUPABASE_LOGS_URL');
  const secret = props.getProperty('SUPABASE_LOGS_SECRET');
  if (!base || !secret) return null;
  return { url: base.replace(/sync-logs\/?$/, name), secret: secret };
}

function logFileId_(u) { const m = String(u || '').match(/\/d\/([A-Za-z0-9_-]{10,})/); return m ? m[1] : ''; }

// "Unknown School" logs hold orders placed through stray links with no school picked. We ignore them.
function ignoredLogSchool_(name) { return normalize_(name) === 'unknownschool'; }

function logJobs_() {
  const jobs = [];
  (getSnapshot_().schools || []).filter(s => !ignoredLogSchool_(s.name)).forEach(s => {
    if (logFileId_(s.cmLogUrl)) jobs.push({ kind: 'cm', school: s.name, id: logFileId_(s.cmLogUrl) });
    if (logFileId_(s.collectionLogUrl)) jobs.push({ kind: 'collection', school: s.name, id: logFileId_(s.collectionLogUrl) });
  });
  return jobs;
}

/** The tab, header row and minimum width of each log. */
function logSheet_(kind, ss) {
  const sheet = kind === 'cm' ? (ss.getSheetByName('New Log') || ss.getSheets()[0]) : ss.getSheets()[0];
  return { sheet: sheet, headerRow: kind === 'cm' ? 2 : 1, minWidth: kind === 'cm' ? 23 : 14 };
}

/** Copies one log to Supabase. Returns 'sent', 'skipped' or an unmatched school name. Throws on failure. */
function syncOneLog_(job, ep, force) {
  const props = PropertiesService.getScriptProperties();
  const seenKey = 'LOGROWS_' + job.id;
  const changed = DriveApp.getFileById(job.id).getLastUpdated().getTime();
  if (!force && String(changed) === props.getProperty(seenKey)) return 'skipped';
  const t = logSheet_(job.kind, SpreadsheetApp.openById(job.id));
  const width = Math.max(t.sheet.getLastColumn(), t.minWidth);
  const last = t.sheet.getLastRow();
  const headers = t.sheet.getRange(t.headerRow, 1, 1, width).getDisplayValues()[0];
  const rows = last > t.headerRow ? t.sheet.getRange(t.headerRow + 1, 1, last - t.headerRow, width).getDisplayValues() : [];
  const res = UrlFetchApp.fetch(ep.url, {
    method: 'post', contentType: 'application/json', headers: { 'x-pangia-secret': ep.secret }, muteHttpExceptions: true,
    payload: JSON.stringify({ kind: job.kind, school: job.school, fileId: job.id, headers: headers, rows: rows, firstRow: t.headerRow + 1 })
  });
  const out = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() !== 200 || out.error) throw new Error(res.getResponseCode() + ' ' + (out.error || ''));
  props.setProperty(seenKey, String(changed));
  return out.unmatched ? 'unmatched:' + out.unmatched : 'sent';
}

/** Copies every CM Log and Collection Log whose Sheet changed since the last copy. Stops after 4.5 minutes and carries on next run. */
function syncLogRows() {
  const ep = logsEndpoint_('sync-log-rows');
  if (!ep) return 'Not set up yet: add SUPABASE_LOGS_URL and SUPABASE_LOGS_SECRET in Script Properties.';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 'Another log job is running. This run was skipped.';
  try {
    const started = Date.now();
    const done = { sent: 0, skipped: 0, failed: 0, unmatched: [] };
    const jobs = logJobs_();
    for (const job of jobs) {
      if (Date.now() - started > 270000) break;
      try {
        const r = syncOneLog_(job, ep, false);
        if (r === 'skipped') done.skipped++;
        else { done.sent++; if (r.indexOf('unmatched:') === 0) done.unmatched.push(r.slice(10)); }
      } catch (e) {
        done.failed++;
        console.warn('Log rows for ' + job.school + ' (' + job.kind + ') failed: ' + e);
      }
    }
    const msg = 'Log rows: ' + done.sent + ' sent, ' + done.skipped + ' unchanged, ' + done.failed + ' failed' +
      (done.unmatched.length ? ', not in Pangia: ' + done.unmatched.join(', ') : '') + ', ' + jobs.length + ' logs in all.';
    console.log(msg);
    return msg;
  } finally {
    lock.releaseLock();
  }
}

// Columns each edit can touch, by header name (lowercase letters and digits only, matched by prefix), with the
// usual column (0-based) when a header is missing. Same layout as the CM Log Automation project's COL constants.
const LOG_EDIT_COLS = {
  cm: { studentName: ['studentname', 1], hall: ['hall', 2], room: ['room', 3], action: ['actionrequired', 5], status: ['status', 11],
    by: ['completedby', 12], date: ['datecompleted', 13], notes: ['notes', 14], key: ['key', 20] },
  collection: { studentName: ['studentname', 1], hall: ['hall', 4], room: ['room', 5], product: ['product', 6], status: ['status', 10],
    by: ['collectedby', 11], date: ['datecollect', 12], notes: ['notes', 13] }
};
const LOG_EDIT_LABELS = { status: 'Status', by: 'Completed or collected by', date: 'Date', notes: 'Notes' };

function logColumns_(kind, headers) {
  const keyOf = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  const keys = headers.map(keyOf);
  const spec = LOG_EDIT_COLS[kind];
  const out = {};
  Object.keys(spec).forEach(f => {
    const i = keys.findIndex(k => k === spec[f][0] || k.indexOf(spec[f][0]) === 0);
    out[f] = i !== -1 ? i : spec[f][1];
  });
  return out;
}

/** A cell as text the way Pangia stores it: dates as YYYY-MM-DD, everything else trimmed. */
function logCellText_(field, value, shown) {
  if (field === 'date') {
    if (value instanceof Date && !isNaN(value.getTime())) return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    const s = String(shown || '').trim();
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2); }
    return s.slice(0, 10);
  }
  return String(shown == null ? '' : shown).trim();
}

/**
 * Writes changes made in Pangia into the Sheets. Each edit is checked first: if someone changed the same cell
 * in the Sheet since, the Sheet's value is kept and Pangia shows the edit as not applied.
 * Logs that got edits are copied back to Supabase straight away.
 */
function applyLogEdits() {
  const ep = logsEndpoint_('log-edits');
  if (!ep) return 'Not set up yet.';
  const call = body => {
    const res = UrlFetchApp.fetch(ep.url, { method: 'post', contentType: 'application/json', headers: { 'x-pangia-secret': ep.secret },
      muteHttpExceptions: true, payload: JSON.stringify(body) });
    const out = JSON.parse(res.getContentText() || '{}');
    if (res.getResponseCode() !== 200 || out.error) throw new Error('log-edits replied ' + res.getResponseCode() + ' ' + (out.error || ''));
    return out;
  };
  const edits = call({ action: 'pending' }).edits || [];
  if (!edits.length) return 'No log edits waiting.';

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 'Another log job is running. Edits wait for the next run.';
  const results = [];
  const touched = {};
  try {
    const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const groups = {};
    edits.forEach(e => { const k = e.kind + '|' + (e.fileId || ''); (groups[k] = groups[k] || []).push(e); });
    Object.keys(groups).forEach(gk => {
      const list = groups[gk];
      const kind = list[0].kind, fileId = list[0].fileId;
      if (!fileId) { list.forEach(e => results.push({ id: e.id, status: 'failed', message: 'This school\'s log has not been copied yet.' })); return; }
      let t, cols, values, shown, first;
      try {
        t = logSheet_(kind, SpreadsheetApp.openById(fileId));
        const width = Math.max(t.sheet.getLastColumn(), t.minWidth);
        const last = t.sheet.getLastRow();
        first = t.headerRow + 1;
        cols = logColumns_(kind, t.sheet.getRange(t.headerRow, 1, 1, width).getDisplayValues()[0]);
        const range = last >= first ? t.sheet.getRange(first, 1, last - t.headerRow, width) : null;
        values = range ? range.getValues() : [];
        shown = range ? range.getDisplayValues() : [];
      } catch (err) {
        console.warn('Could not open the log for ' + list[0].school + ': ' + err);
        list.forEach(e => results.push({ id: e.id, status: 'failed', message: 'Could not open the Google Sheet.' }));
        return;
      }
      const ids = kind === 'cm' ? ['studentName', 'hall', 'room', 'action'] : ['studentName', 'hall', 'room', 'product'];
      const same = (i, m) => (kind !== 'cm' || !m.key || String(shown[i][cols.key]).trim() === m.key) &&
        ids.every(f => norm(shown[i][cols[f]]) === norm(m[f]));
      list.forEach(e => {
        try {
          let i = e.row - first;
          if (!(i >= 0 && i < shown.length && same(i, e.match))) {
            const hits = [];
            shown.forEach((r, j) => { if (same(j, e.match)) hits.push(j); });
            i = hits.length === 1 ? hits[0] : -1;
          }
          if (i < 0) { results.push({ id: e.id, status: 'failed', message: 'That row was moved or removed in the Sheet.' }); return; }
          const fields = Object.keys(e.changes || {}).filter(f => LOG_EDIT_LABELS[f]);
          const clash = fields.filter(f => {
            const now = logCellText_(f, values[i][cols[f]], shown[i][cols[f]]);
            return now !== String(e.changes[f].old || '') && now !== String(e.changes[f].new || '');
          });
          if (clash.length) {
            results.push({ id: e.id, status: 'conflict', message: 'Changed in the Sheet since: ' + clash.map(f => LOG_EDIT_LABELS[f]).join(', ') + '. The Sheet\'s values were kept.' });
            return;
          }
          fields.forEach(f => {
            const v = String(e.changes[f].new || '');
            const cell = t.sheet.getRange(first + i, cols[f] + 1);
            if (f === 'date' && v) {
              const p = v.split('-').map(Number);
              cell.setValue(new Date(p[0], p[1] - 1, p[2])).setNumberFormat('yyyy-mm-dd');
            } else {
              cell.setValue(v);
            }
            values[i][cols[f]] = v;
            shown[i][cols[f]] = v;
          });
          results.push({ id: e.id, status: 'applied', message: '' });
          touched[fileId] = { kind: kind, school: e.school, id: fileId };
        } catch (err) {
          console.warn('Log edit ' + e.id + ' failed: ' + err);
          results.push({ id: e.id, status: 'failed', message: 'The Sheet refused the change. ' + String(err.message || err).slice(0, 200) });
        }
      });
    });
    SpreadsheetApp.flush();
    call({ action: 'results', results: results });
    const rowsEp = logsEndpoint_('sync-log-rows');
    Object.keys(touched).forEach(id => {
      try { syncOneLog_(touched[id], rowsEp, true); } catch (err) { console.warn('Copy after edits failed for ' + touched[id].school + ': ' + err); }
    });
  } finally {
    lock.releaseLock();
  }
  const count = s => results.filter(r => r.status === s).length;
  const msg = 'Log edits: ' + count('applied') + ' saved to the Sheets, ' + count('conflict') + ' kept the Sheet\'s value, ' + count('failed') + ' failed.';
  console.log(msg);
  return msg;
}

/** Run once by hand: starts the timers (copy every 15 minutes, edits every 5) and copies the logs the first time. */
function setupLogRowsSync() {
  ScriptApp.getProjectTriggers().filter(t => ['syncLogRows', 'applyLogEdits'].indexOf(t.getHandlerFunction()) !== -1).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncLogRows').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('applyLogEdits').timeBased().everyMinutes(5).create();
  console.log(applyLogEdits());
  console.log(syncLogRows());
}

/* ------------------------------------------------------------------ */
/* Log sharing: Pangia decides who can edit each school's log Sheets   */
/* ------------------------------------------------------------------ */

/**
 * Gives each school's active Campus Managers (from Pangia, Users and Roles) edit access to that school's
 * CM Log, Collection Log and Delivery Log, and takes it away from Campus Managers who are no longer on that school.
 * Only people who are Campus Managers or School Admins in Pangia are ever removed. The owner, our team and anyone
 * shared by hand stay.
 *
 * Never sends email: shares go through the Drive API with notification emails turned off. Needs the Drive API
 * service (Services, +, Drive API, v3). Without it, nothing is shared.
 * Never shares the same file with the same person twice: every share it tries is remembered (Script Property
 * LA_<fileId>), so an email that isn't a Google account is tried once and then left alone.
 * Pass true to only count what would change.
 */
function syncLogAccess(previewOnly) {
  const ep = logsEndpoint_('log-edits');
  if (!ep) return 'Not set up yet: add SUPABASE_LOGS_URL and SUPABASE_LOGS_SECRET in Script Properties.';
  if (typeof Drive === 'undefined' || !Drive.Permissions) {
    return 'Log sharing is off: add the Drive API service first (Services, +, Drive API, v3, Add). Nothing was shared.';
  }
  const dry = previewOnly === true;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return 'Another log job is running. This run was skipped.';
  try {
    const res = UrlFetchApp.fetch(ep.url, { method: 'post', contentType: 'application/json', headers: { 'x-pangia-secret': ep.secret },
      muteHttpExceptions: true, payload: JSON.stringify({ action: 'access' }) });
    const out = JSON.parse(res.getContentText() || '{}');
    if (res.getResponseCode() !== 200 || out.error) throw new Error('log-edits replied ' + res.getResponseCode() + ' ' + (out.error || ''));

    const byKey = {};
    (out.schools || []).forEach(s => (s.keys || []).concat([normalize_(s.name)]).forEach(k => { if (k) byKey[k] = s; }));
    const managed = {};
    (out.managed || []).forEach(e => { managed[String(e).toLowerCase()] = true; });
    const snap = (getSnapshot_().schools || []).filter(s => !ignoredLogSchool_(s.name));
    const props = PropertiesService.getScriptProperties();
    const plan = snap.map(s => {
      const a = byKey[normalize_(s.name)];
      return [s.name, a ? a.emails : null, logFileId_(s.cmLogUrl), logFileId_(s.collectionLogUrl), logFileId_(s.deliveryLogUrl)];
    });

    const mask = e => String(e).replace(/^(.).*?@/, '$1***@');
    const started = Date.now();
    const done = { files: 0, added: 0, removed: 0, failed: 0, cantAdd: [], unmatched: [], stoppedEarly: false };
    for (const p of plan) {
      if (Date.now() - started > 270000) { done.stoppedEarly = true; break; }
      const want = (p[1] || []).map(e => String(e).toLowerCase());
      const ids = p.slice(2).filter((id, i, all) => id && all.indexOf(id) === i);
      if (!ids.length) continue;
      if (!p[1]) { done.unmatched.push(p[0]); continue; }
      for (const id of ids) {
        try {
          const perms = (Drive.Permissions.list(id, { fields: 'permissions(id,emailAddress,role,type)', supportsAllDrives: true }).permissions || [])
            .filter(x => x.type === 'user' && x.emailAddress);
          const owner = (perms.filter(x => x.role === 'owner')[0] || {}).emailAddress || '';
          const have = {};
          perms.forEach(x => { if (x.role === 'writer' || x.role === 'owner') have[x.emailAddress.toLowerCase()] = x.id; });
          const triedKey = 'LA_' + id;
          let tried = [];
          try { tried = JSON.parse(props.getProperty(triedKey) || '[]'); } catch (e) { tried = []; }
          const name = DriveApp.getFileById(id).getName();
          done.files++;

          // Add: wanted, not an editor yet, and never tried on this file before.
          want.filter(e => e !== owner.toLowerCase() && !have[e] && tried.indexOf(e) === -1).forEach(e => {
            if (dry) { done.added++; console.log('Would add ' + mask(e) + ' to ' + name); return; }
            tried.push(e);
            try {
              Drive.Permissions.create({ role: 'writer', type: 'user', emailAddress: e }, id, { sendNotificationEmail: false, supportsAllDrives: true });
              done.added++; console.log('Added ' + mask(e) + ' to ' + name);
            } catch (err) {
              done.cantAdd.push(mask(e)); console.warn('Could not add ' + mask(e) + ' to ' + name + ' (not a Google account?): ' + err);
            }
          });

          // Remove: Pangia people who are editors here but no longer on this school.
          Object.keys(have).filter(e => managed[e] && want.indexOf(e) === -1 && e !== owner.toLowerCase()).forEach(e => {
            if (!dry) Drive.Permissions.remove(id, have[e], { supportsAllDrives: true });
            done.removed++; console.log((dry ? 'Would remove ' : 'Removed ') + mask(e) + ' from ' + name);
          });

          // Forget people no longer wanted here, so they're shared again if they come back.
          if (!dry) {
            const keep = tried.filter(e => want.indexOf(e) !== -1);
            if (keep.length) props.setProperty(triedKey, JSON.stringify(keep)); else props.deleteProperty(triedKey);
          }
        } catch (err) {
          done.failed++;
          console.warn('Log sharing for ' + p[0] + ' failed on file ' + id + ': ' + err);
        }
      }
    }
    return (dry ? 'Preview only, nothing changed. ' : '') + 'Log sharing: ' + done.files + ' files checked, ' +
      done.added + (dry ? ' would be added, ' : ' added, ') + done.removed + (dry ? ' would be removed' : ' removed') +
      (done.failed ? ', ' + done.failed + ' files failed' : '') +
      (done.cantAdd.length ? '. Could not add, not tried again (no Google account?): ' + done.cantAdd.filter((x, i, a) => a.indexOf(x) === i).join(', ') : '') +
      (done.unmatched.length ? '. Schools not found in Pangia: ' + done.unmatched.join(', ') : '') +
      (done.stoppedEarly ? '. Stopped at the time limit; the next run carries on.' : '') + '.';
  } finally {
    lock.releaseLock();
  }
}

/**
 * One time, after switching to the no-email version: marks everyone who is already an editor, or was already
 * shared by the old version, as done, so nobody is shared again. Run this before setupLogAccess.
 */
function markLogSharesDone() {
  const ep = logsEndpoint_('log-edits');
  if (!ep) return console.log('Not set up yet.');
  const res = UrlFetchApp.fetch(ep.url, { method: 'post', contentType: 'application/json', headers: { 'x-pangia-secret': ep.secret },
    muteHttpExceptions: true, payload: JSON.stringify({ action: 'access' }) });
  const out = JSON.parse(res.getContentText() || '{}');
  const byKey = {};
  (out.schools || []).forEach(s => (s.keys || []).concat([normalize_(s.name)]).forEach(k => { if (k) byKey[k] = s; }));
  const props = PropertiesService.getScriptProperties();
  let n = 0;
  (getSnapshot_().schools || []).filter(s => !ignoredLogSchool_(s.name)).forEach(s => {
    const a = byKey[normalize_(s.name)];
    if (!a || !a.emails.length) return;
    [s.cmLogUrl, s.collectionLogUrl, s.deliveryLogUrl].map(logFileId_).filter(Boolean).forEach(id => {
      props.setProperty('LA_' + id, JSON.stringify(a.emails.map(e => String(e).toLowerCase())));
      n++;
    });
  });
  console.log('Marked ' + n + ' log files as already shared. No one was shared or emailed.');
}

/** Run this first: shows what syncLogAccess would change, without changing anything. */
function previewLogAccess() { console.log(syncLogAccess(true)); }

/** Run once to turn on log sharing every 15 minutes. */
function setupLogAccess() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncLogAccess').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncLogAccess').timeBased().everyMinutes(15).create();
  console.log(syncLogAccess());
}

/* ------------------------------------------------------------------ */
/* Home dashboard: daily trend stats and the to-do strip               */
/* ------------------------------------------------------------------ */

/** Upserts one row per day in Daily Stats from fields: { Schools: 66, ... }. Blank fields keep their value. */
function upsertDailyStats_(day, fields) {
  const head = MASTER_TABS['Daily Stats'];
  const t = finRows_('Daily Stats', head.length);
  let i = t.rows.findIndex(r => dateOnly_(r[0]) === day);
  const row = i === -1 ? head.map(() => '') : t.rows[i].slice();
  row[0] = day;
  Object.keys(fields).forEach(k => { const j = head.indexOf(k); if (j > 0 && fields[k] !== '' && fields[k] != null) row[j] = fields[k]; });
  row[head.length - 1] = new Date();
  if (i === -1) t.sheet.appendRow(row); else t.sheet.getRange(i + 2, 1, 1, head.length).setValues([row]);
  CacheService.getScriptCache().remove('trends_v1');
}

function recordDailyStats_(snapshot) {
  const s = snapshot.schools || [];
  const scored = s.filter(x => x.health);
  upsertDailyStats_(ymd_(new Date()), {
    'Schools': s.length,
    'Avg Health': scored.length ? Math.round(scored.reduce((a, x) => a + x.health.score, 0) / scored.length) : '',
    'Critical': s.filter(x => x.stockStatus === 'Critical').length,
    'In Stock': s.reduce((a, x) => a + (x.inStock || 0), 0),
    'Ordered': s.reduce((a, x) => a + (x.ordered || 0), 0),
    'Renewals 90': s.filter(x => x.contract && x.contract.status === 'Renewing soon').length
  });
}

/** Web orders and revenue per day for the last 35 days, from the synced Sales Orders rows. */
function recordWebDaily_(orderRows) {
  const since = ymd_(new Date(Date.now() - 35 * 86400000));
  const by = {};
  orderRows.forEach(r => {
    const d = String(dateOnly_(r[2]));
    if (d < since) return;
    const b = by[d] = by[d] || { n: 0, rev: 0 };
    b.n++; b.rev += (Number(r[8]) || 0) + (Number(r[11]) || 0) + (Number(r[20]) || 0);
  });
  for (let t = Date.now() - 35 * 86400000; t <= Date.now(); t += 86400000) {
    const d = ymd_(new Date(t));
    const b = by[d] || { n: 0, rev: 0 };
    upsertDailyStats_(d, { 'Web Orders': b.n, 'Web Revenue': Math.round(b.rev * 100) / 100 });
  }
}

function readTrends_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('trends_v1');
  if (hit) return JSON.parse(hit);
  const head = MASTER_TABS['Daily Stats'];
  const since = ymd_(new Date(Date.now() - 31 * 86400000));
  const num = v => (v === '' || v == null ? null : Number(v));
  const out = finRows_('Daily Stats', head.length).rows.filter(r => r[0] && String(dateOnly_(r[0])) >= since).map(r => ({
    d: dateOnly_(r[0]), schools: num(r[1]), health: num(r[2]), critical: num(r[3]), inStock: num(r[4]), ordered: num(r[5]), renewals: num(r[6]), web: num(r[7]), rev: num(r[8])
  })).sort((a, b) => a.d.localeCompare(b.d));
  cache.put('trends_v1', JSON.stringify(out), 600);
  return out;
}

/** Things that need someone today, built from real data and filtered by role. */
function todoFor_(user, schools) {
  const out = [];
  const add = (tone, count, label, href) => { if (count) out.push({ tone: tone, count: count, label: label, href: href }); };
  const soon = schools.filter(s => s.contract && s.contract.daysLeft != null && s.contract.daysLeft <= 30 && s.contract.daysLeft >= 0);
  if (can_(user, 'contract.dates')) add('bad', soon.length, soon.length === 1 ? 'contract ends within 30 days' : 'contracts end within 30 days', '#/contracts');
  if (can_(user, 'logs') || can_(user, 'inventory')) {
    const crit = schools.filter(s => s.stockStatus === 'Critical').length;
    add('bad', crit, crit === 1 ? 'school at critical stock' : 'schools at critical stock', '#/inventory?tab=rental');
  }
  if (can_(user, 'contacts.review')) {
    const rev = contactsFor_(user).filter(c => c.review && c.status === 'Active').length;
    add('warn', rev, rev === 1 ? 'contact to review' : 'contacts to review', '#/contacts?filter=review');
  }
  if (can_(user, 'finance')) {
    try {
      const terms = readTerms_(), invoices = readInvoices_(), today = ymd_(new Date());
      const ready = invoices.filter(i => i.status === 'Ready').length;
      add('warn', ready, ready === 1 ? 'invoice ready to send from QuickBooks' : 'invoices ready to send from QuickBooks', '#/finance?tab=invoices');
      const overdue = invoices.filter(i => i.status === 'In QuickBooks' && i.due && i.due < today).length;
      add('bad', overdue, overdue === 1 ? 'invoice overdue' : 'invoices overdue', '#/finance?tab=invoices');
      const due = leaseDue_(terms, invoices).length;
      add('warn', due, due === 1 ? 'lease invoice to prepare' : 'lease invoices to prepare', '#/finance?tab=leases');
      const filings = readFilings_();
      let fdue = 0;
      readTaxStates_().filter(s => s.registered).forEach(s => filingPeriods_(s).forEach(p => {
        if (p.closed && !filings.some(f => f.state === s.state && f.period === p.period) && p.due <= ymd_(new Date(Date.now() + 14 * 86400000))) fdue++;
      }));
      add('bad', fdue, fdue === 1 ? 'sales tax filing due or overdue' : 'sales tax filings due or overdue', '#/finance?tab=tax');
      const exp = readExemptions_().filter(e => e.status === 'Exempt' && e.expires && e.expires <= ymd_(new Date(Date.now() + 30 * 86400000))).length;
      add('warn', exp, exp === 1 ? 'exemption certificate expiring' : 'exemption certificates expiring', '#/finance?tab=exemptions');
    } catch (e) { console.warn('Finance to-do failed: ' + e); }
  }
  if (can_(user, 'inventory.edit')) {
    try {
      const empty = inventoryState_().locations.filter(l => l.kind === 'warehouse' && !l.last).length;
      add('mute', empty, empty === 1 ? 'warehouse without a starting count' : 'warehouses without a starting count', '#/inventory');
    } catch (e) { console.warn('Inventory to-do failed: ' + e); }
  }
  return out;
}

function getSnapshot_() {
  const hit = CacheService.getScriptCache().get('snapshot_v2');
  if (hit) return JSON.parse(hit);
  const files = pangiaFolder_().getFilesByName(CONFIG.SNAPSHOT_FILE_NAME);
  if (files.hasNext()) {
    const json = files.next().getBlob().getDataAsString();
    if (json.length < 95000) CacheService.getScriptCache().put('snapshot_v2', json, 1200);
    return JSON.parse(json);
  }
  return refreshSnapshot();
}

function buildSnapshot_() {
  const props = PropertiesService.getScriptProperties();
  const cmFolderId = props.getProperty('CM_LOG_FOLDER_ID');
  if (!cmFolderId) throw userError_('CM Log folder is not connected. Set CM_LOG_FOLDER_ID.');

  const inventory = readInventory_();
  const contracts = readContracts_();
  const deliveryFiles = listLogFiles_(props.getProperty('DELIVERY_LOG_FOLDER_ID'));
  const collectionFiles = listLogFiles_(props.getProperty('COLLECTION_LOG_FOLDER_ID'));

  const schools = [];
  const usedContracts = {};
  const files = DriveApp.getFolderById(cmFolderId).getFiles();
  while (files.hasNext()) {
    const f = files.next();
    const rawName = f.getName();
    const cleaned = rawName.replace(/^(do not use|new):\s*/i, '').trim();
    if (!/-\s*cm log\s*$/i.test(cleaned)) continue;
    const name = cleaned.replace(/\s*-\s*cm log$/i, '').trim();
    if (isHidden_(name)) continue;

    const school = {
      name: name,
      key: normalize_(name),
      cmLogUrl: f.getUrl(),
      deliveryLogUrl: findLogUrl_(deliveryFiles, name),
      collectionLogUrl: findLogUrl_(collectionFiles, name),
      openTasks: countOpenTasks_(f.getId()),
      products: [],
      ordered: null,
      inStock: null,
      stockStatus: null,
      contract: null
    };

    const inv = findByName_(inventory, name);
    if (inv) {
      school.products = inv.products;
      school.ordered = inv.ordered;
      school.inStock = inv.inStock;
      school.stockStatus = worstStatus_(inv.products.map(p => p.status));
    }
    const cKey = findKeyByName_(contracts, name);
    if (cKey) { school.contract = contracts[cKey]; usedContracts[cKey] = true; }

    school.health = health_(school);
    schools.push(school);
  }

  // Schools with a contract but no CM Log (for example lease schools).
  Object.keys(contracts).forEach(key => {
    if (usedContracts[key]) return;
    const c = contracts[key];
    if (isHidden_(c.school)) return;
    const school = {
      name: c.school, key: key, contractOnly: true,
      cmLogUrl: '', deliveryLogUrl: findLogUrl_(deliveryFiles, c.school), collectionLogUrl: findLogUrl_(collectionFiles, c.school),
      openTasks: null, products: [], ordered: null, inStock: null, stockStatus: null, contract: c
    };
    const inv = findByName_(inventory, c.school);
    if (inv) {
      school.products = inv.products;
      school.ordered = inv.ordered;
      school.inStock = inv.inStock;
      school.stockStatus = worstStatus_(inv.products.map(p => p.status));
    }
    school.health = health_(school);
    schools.push(school);
  });

  schools.sort((a, b) => a.name.localeCompare(b.name));
  return { builtAt: new Date().toISOString(), schools: schools };
}

function findByName_(map, name) {
  const k = findKeyByName_(map, name);
  return k ? map[k] : null;
}

function findKeyByName_(map, name) {
  const key = normalize_(name);
  if (map[key]) return key;
  return Object.keys(map).find(k2 => namesMatch_(k2, key)) || null;
}

function isHidden_(name) {
  const key = normalize_(name);
  return CONFIG.HIDDEN_SCHOOLS.some(h => normalize_(h) === key);
}

function countOpenTasks_(fileId) {
  try {
    const ss = SpreadsheetApp.openById(fileId);
    const sheet = ss.getSheetByName('New Log') || ss.getSheets()[0];
    const last = sheet.getLastRow();
    if (last < 3) return 0;
    const width = CONFIG.CM_KEY_COL - CONFIG.CM_STATUS_COL + 1;
    const keyOffset = CONFIG.CM_KEY_COL - CONFIG.CM_STATUS_COL;
    const rows = sheet.getRange(3, CONFIG.CM_STATUS_COL, last - 2, width).getValues();
    const keys = new Set();
    rows.forEach(r => {
      if (r[0] !== 'Pending' && r[0] !== 'Partially Completed') return;
      let k = r[keyOffset];
      if (typeof k === 'string' && k.indexOf('manual-') !== 0 && k.indexOf('webapp-') !== 0) {
        const parts = k.split('-');
        if (parts.length === 2) k = parts[0];
      }
      keys.add(String(k));
    });
    return keys.size;
  } catch (e) {
    return 0;
  }
}

function listLogFiles_(folderId) {
  const out = [];
  if (!folderId) return out;
  try {
    const folder = DriveApp.getFolderById(folderId);
    const add = (it) => { while (it.hasNext()) { const f = it.next(); out.push({ key: normalize_(f.getName()), url: f.getUrl() }); } };
    add(folder.getFiles());
    const subs = folder.getFolders();
    while (subs.hasNext()) add(subs.next().getFiles());
  } catch (e) {
    console.warn('Could not read log folder ' + folderId + ': ' + e);
  }
  return out;
}

function findLogUrl_(files, schoolName) {
  const key = normalize_(schoolName);
  if (key.length < 4) return '';
  const hit = files.find(f => f.key.indexOf(key) !== -1);
  return hit ? hit.url : '';
}

/**
 * Reads the Inventory Dashboard sheet by header names (School, Product,
 * Ordered, In Stock, Status), so column order changes don't break it.
 */
function readInventory_() {
  const out = {};
  try {
    const ss = SpreadsheetApp.openById(CONFIG.INVENTORY_SHEET_ID);
    const sheet = ss.getSheets().find(s => s.getSheetId() === CONFIG.INVENTORY_GID) || ss.getSheets()[0];
    const values = sheet.getDataRange().getValues();
    if (values.length < 2) return out;

    const headers = values[0].map(h => String(h).trim().toLowerCase());
    const col = re => headers.findIndex(h => re.test(h));
    const c = {
      school: col(/school|university/),
      product: col(/product/),
      ordered: col(/ordered/),
      inStock: col(/in\s*stock/) !== -1 ? col(/in\s*stock/) : col(/stock/),
      status: col(/status/)
    };
    if (c.school < 0 || c.product < 0) return out;

    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      const school = String(row[c.school] || '').trim();
      const label = String(row[c.product] || '').trim();
      if (!school || !label) continue;

      const ordered = c.ordered >= 0 ? num_(row[c.ordered]) : null;
      const inStock = c.inStock >= 0 ? num_(row[c.inStock]) : null;
      const rawStatus = c.status >= 0 ? String(row[c.status] || '') : '';
      const key = normalize_(school);
      if (!out[key]) out[key] = { name: school, products: [], ordered: 0, inStock: 0 };
      const entry = out[key];
      entry.products.push({ label: label, ordered: ordered, inStock: inStock, status: stockStatus_(rawStatus, inStock, ordered) });
      if (ordered != null) entry.ordered += ordered;
      if (inStock != null) entry.inStock += inStock;
    }
  } catch (e) {
    console.warn('Inventory read failed: ' + e);
  }
  return out;
}

function stockStatus_(raw, inStock, ordered) {
  const r = String(raw || '').toLowerCase();
  if (/restock|critical|out of stock/.test(r)) return 'Critical';
  if (/unusual|check/.test(r)) return 'Check';
  if (/low|reorder/.test(r)) return 'Low';
  if (/healthy|good|ok/.test(r)) return 'Healthy';
  if (inStock == null) return 'Check';
  if (!ordered) return 'Healthy';
  const ratio = inStock / ordered;
  if (ratio < 0.25) return 'Critical';
  if (ratio < 0.6) return 'Low';
  return 'Healthy';
}

function worstStatus_(statuses) {
  const order = ['Critical', 'Check', 'Low', 'Healthy'];
  for (let i = 0; i < order.length; i++) if (statuses.indexOf(order[i]) !== -1) return order[i];
  return null;
}

/* ------------------------------------------------------------------ */
/* Contracts                                                           */
/* ------------------------------------------------------------------ */

function contractsSheet_() {
  const folder = pangiaFolder_();
  const existing = folder.getFilesByName(CONFIG.CONTRACTS_SHEET_NAME);
  if (existing.hasNext()) return SpreadsheetApp.openById(existing.next().getId()).getSheets()[0];

  const ss = SpreadsheetApp.create(CONFIG.CONTRACTS_SHEET_NAME);
  DriveApp.getFileById(ss.getId()).moveTo(folder);
  const sheet = ss.getSheets()[0];
  sheet.setName('Contracts');
  sheet.getRange(1, 1, 1, 4).setValues([['School', 'Start Date', 'End Date', 'PDF Link']])
    .setBackground('#054D80').setFontColor('#ffffff').setFontWeight('bold');
  sheet.setFrozenRows(1);
  return sheet;
}

function contractStatus_(start, end) {
  if (!(start instanceof Date) || !(end instanceof Date)) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (today < start) return { status: 'Pending', daysLeft: Math.round((end - today) / 86400000) };
  if (today > end) return { status: 'Expired', daysLeft: Math.round((end - today) / 86400000) };
  const daysLeft = Math.round((end - today) / 86400000);
  return { status: daysLeft <= CONFIG.RENEWAL_WINDOW_DAYS ? 'Renewing soon' : 'Active', daysLeft: daysLeft };
}

/** One record per school: the current contract if there is one, otherwise the latest. */
function readContracts_() {
  const sheet = contractsSheet_();
  const last = sheet.getLastRow();
  const out = {};
  if (last < 2) return out;

  sheet.getRange(2, 1, last - 1, 6).getValues().forEach(r => {
    const school = String(r[0] || '').trim();
    const st = contractStatus_(r[1], r[2]);
    if (!school || !st) return;
    const rec = {
      school: school, status: st.status, daysLeft: st.daysLeft,
      start: iso_(r[1]), end: iso_(r[2]), pdf: /^https:\/\//i.test(String(r[3] || '')) ? String(r[3]) : '',
      type: String(r[4] || '').trim(), note: String(r[5] || '').trim()
    };
    const key = normalize_(school);
    const prev = out[key];
    const current = s => s === 'Active' || s === 'Renewing soon';
    if (!prev) { out[key] = rec; return; }
    if (current(rec.status) && !current(prev.status)) { out[key] = rec; return; }
    if (current(rec.status) === current(prev.status) && new Date(rec.end) > new Date(prev.end)) out[key] = rec;
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Health score: contract 40 + stock coverage 40 + open CM tasks 20   */
/* ------------------------------------------------------------------ */

function health_(s) {
  const cStatus = s.contract ? s.contract.status : null;
  const contractPts = cStatus === 'Active' ? 40 : cStatus === 'Renewing soon' ? 28 : cStatus === 'Pending' ? 24 : cStatus === 'Expired' ? 0 : 20;

  let stockPts = 20;
  if (s.ordered && s.inStock != null) stockPts = Math.round(Math.min(s.inStock / s.ordered, 1) * 40);
  else if (s.ordered === 0 && s.inStock != null) stockPts = 40;

  const taskPts = Math.max(0, 20 - (s.openTasks || 0) * 3);
  return { score: contractPts + stockPts + taskPts, contract: contractPts, stock: stockPts, tasks: taskPts };
}

/* ------------------------------------------------------------------ */
/* Role-based shaping: never send more than a role should see          */
/* ------------------------------------------------------------------ */

function shapeSchool_(s, user) {
  const role = user.role;
  if (role === 'Manager') return s;
  if (TEAM_ROLES.indexOf(role) !== -1) {
    const out = {
      name: s.name, key: s.key, openTasks: s.openTasks, products: s.products, ordered: s.ordered, inStock: s.inStock,
      stockStatus: s.stockStatus, contractOnly: !!s.contractOnly, health: s.health, contract: null
    };
    if (can_(user, 'logs')) { out.cmLogUrl = s.cmLogUrl; out.deliveryLogUrl = s.deliveryLogUrl; out.collectionLogUrl = s.collectionLogUrl; }
    if (s.contract) {
      out.contract = { status: s.contract.status, end: s.contract.end, daysLeft: s.contract.daysLeft, type: s.contract.type };
      if (can_(user, 'contract.dates')) out.contract.start = s.contract.start;
      if (can_(user, 'contract.docs')) { out.contract.pdf = s.contract.pdf; out.contract.note = s.contract.note; }
    }
    return out;
  }
  if (role === 'Campus Manager') {
    return {
      name: s.name, key: s.key, cmLogUrl: s.cmLogUrl, deliveryLogUrl: s.deliveryLogUrl, collectionLogUrl: s.collectionLogUrl,
      openTasks: s.openTasks, products: s.products, ordered: s.ordered, inStock: s.inStock, stockStatus: s.stockStatus,
      contractOnly: !!s.contractOnly,
      contract: s.contract ? { status: s.contract.status, end: s.contract.end, daysLeft: s.contract.daysLeft, type: s.contract.type } : null,
      health: s.health
    };
  }
  return {
    name: s.name, key: s.key, cmLogUrl: s.cmLogUrl, deliveryLogUrl: s.deliveryLogUrl, collectionLogUrl: s.collectionLogUrl,
    products: s.products.map(p => ({ label: p.label }))
  };
}

function scopedSchools_(user) {
  return getSnapshot_().schools.filter(s => inScope_(user, s.name)).map(s => shapeSchool_(s, user));
}

/* ------------------------------------------------------------------ */
/* API actions                                                         */
/* ------------------------------------------------------------------ */

function apiBootstrap_(user) {
  const snapshot = getSnapshot_();
  const schools = snapshot.schools.filter(s => inScope_(user, s.name)).map(s => shapeSchool_(s, user));
  const names = schools.map(s => s.name);
  const activity = readActivity_(40).filter(a => !a.school || names.some(n => namesMatch_(n, a.school))).slice(0, 12);

  const out = {
    user: { email: user.email, name: user.name, role: user.role, picture: user.picture },
    caps: capsFor_(user),
    schools: schools,
    activity: activity,
    builtAt: snapshot.builtAt,
    regFields: REG_FIELDS.map(f => ({ key: f.key, label: f.label, type: f.type || 'text', max: f.max }))
  };
  if (user.role === 'Manager') out.inventoryDashboardUrl = CONFIG.INVENTORY_DASHBOARD_URL;
  // Sent only to signed-in users, so app links stay out of the public front end.
  if (user.role !== 'School Admin') out.apps = INTERNAL_APPS.filter(a => a.roles.indexOf('*') !== -1 || a.roles.indexOf(user.role) !== -1).map(a => ({ name: a.name, url: a.url, icon: a.icon }));
  out.contacts = contactsFor_(user);
  out.contactRoles = CONTACT_ROLES;
  if (can_(user, 'map')) out.locations = locationsFor_(user, names);
  if (can_(user, 'storage')) out.storage = storageFor_(user);
  if (can_(user, 'inventory')) { try { out.invSummary = inventorySummary_(); } catch (e) { console.warn('Inventory summary failed: ' + e); } }
  if (user.role !== 'School Admin' && user.role !== 'Campus Manager') {
    try { out.trends = readTrends_(); } catch (e) { console.warn('Trends failed: ' + e); }
    try { out.todo = todoFor_(user, schools); } catch (e) { console.warn('To-do failed: ' + e); }
  }
  if (can_(user, 'assets')) {
    out.assets = assetsFor_(user);
    out.assetOptions = { categories: ASSET_CATEGORIES, audiences: ASSET_AUDIENCES, roles: ROLES.filter(r => r !== 'School Admin') };
  }
  if (user.role === 'School Admin' && schools[0]) {
    out.registered = readRegisteredInfo_(schools[0].name);
    out.history = readHistory_(schools[0].name, 20);
  }
  return out;
}

function apiSchool_(user, payload) {
  const name = cleanText_(payload.name, 200);
  const school = scopedSchools_(user).find(s => s.name === name);
  if (!school) throw userError_('That school was not found, or it is not assigned to you.');

  const out = {
    school: school,
    activity: readActivity_(200).filter(a => a.school && namesMatch_(a.school, school.name)).slice(0, 10)
  };
  out.registered = readRegisteredInfo_(school.name);
  out.contacts = contactsFor_(user).filter(ct => normalize_(ct.school) === normalize_(school.name));
  out.profile = profileFor_(school.name, user);
  if (user.role === 'Manager' || user.role === 'School Admin') out.history = readHistory_(school.name, 20);
  if (can_(user, 'contract.docs')) {
    out.contracts = readContractRows_(school.name);
    out.docs = readContractDocs_(school.name);
    out.contractHistory = readHistory_(school.name, 30, 'contract');
  }
  if (can_(user, 'contacts.edit')) out.contactHistory = readHistory_(school.name, 15, 'contact');
  if (can_(user, 'storage')) {
    out.storage = storageFor_(user).filter(st => normalize_(st.school) === normalize_(school.name));
    if (can_(user, 'storage.edit')) out.storageHistory = readHistory_(school.name, 15, 'storage');
  }
  if (can_(user, 'finance')) out.billing = financeForSchool_(school.name);
  if (can_(user, 'inventory')) out.inventory = inventoryForSchool_(school.name);
  if (can_(user, 'onboarding')) {
    const key = schoolKey_(school.name);
    out.onboarding = readOnboarding_().some(r => r.item === '_start' && schoolKey_(r.school) === key) ? onboardingFor_(school.name, onboardingCtx_()) : { started: false };
  }
  if (can_(user, 'map')) out.location = (locationsFor_(user, [school.name]).filter(l => normalize_(l.school) === normalize_(school.name))[0]) || null;
  if (user.role === 'Manager') {
    out.people = readUsers_()
      .filter(u => u.status === 'Active' && u.role !== 'Manager' && u.schoolScope.some(sc => namesMatch_(sc, school.name)))
      .map(u => ({ name: u.name || u.email, email: u.email, role: u.role }));
  }
  return out;
}

function apiSaveRegisteredInfo_(user, payload) {
  const name = cleanText_(payload.school, 200);
  if (user.role !== 'Manager' && user.role !== 'School Admin') throw userError_('Only Managers and School Admins can edit registered info.');
  const school = scopedSchools_(user).find(s => s.name === name);
  if (!school) throw userError_('You can only edit your own school.');

  const values = payload.values || {};
  const clean = {};
  REG_FIELDS.forEach(f => {
    let v = cleanText_(values[f.key], f.max);
    if (v && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw userError_('Please enter a valid email address.');
    if (v && f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw userError_(f.label + ' must be a date.');
    clean[f.key] = v;
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let changed = [];
  try {
    const sheet = dataSheet_('Registered Info');
    const rowIndex = findRegRow_(sheet, school.name);
    const current = rowIndex ? rowToReg_(sheet.getRange(rowIndex, 1, 1, REG_FIELDS.length + 3).getValues()[0]) : {};
    const now = new Date();

    changed = REG_FIELDS.filter(f => (current[f.key] || '') !== clean[f.key]);
    if (changed.length === 0) return { registered: readRegisteredInfo_(school.name), history: readHistory_(school.name, 20), changed: 0 };

    const row = [school.name].concat(REG_FIELDS.map(f => clean[f.key])).concat([now, user.email]);
    if (rowIndex) sheet.getRange(rowIndex, 1, 1, row.length).setValues([row]);
    else sheet.appendRow(row);

    const hist = dataSheet_('History');
    changed.forEach(f => hist.appendRow([Utilities.getUuid(), now, school.name, f.key, current[f.key] || '', clean[f.key], user.email, user.name, false]));
  } finally {
    lock.releaseLock();
  }

  const labels = changed.map(f => f.label).join(', ');
  logActivity_(school.name, 'SA', 'Registered info updated: ' + labels, user.name);
  notifyManagers_('Pangia: ' + school.name + ' registered info updated',
    '<p><b>' + escapeHtml_(user.name) + '</b> updated registered info for <b>' + escapeHtml_(school.name) + '</b>.</p>' +
    '<p>Changed: ' + escapeHtml_(labels) + '</p>' +
    '<p><a href="' + CONFIG.APP_URL + '/#/school/' + encodeURIComponent(school.name) + '">Open in Pangia</a></p>');

  return { registered: readRegisteredInfo_(school.name), history: readHistory_(school.name, 20), changed: changed.length };
}

function apiUndoChange_(user, payload) {
  if (user.role !== 'Manager' && user.role !== 'School Admin') throw userError_('Only Managers and School Admins can undo changes.');
  const id = cleanText_(payload.id, 64);

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let schoolName, field;
  try {
    const hist = dataSheet_('History');
    const last = hist.getLastRow();
    if (last < 2) throw userError_('That change was not found.');
    const rows = hist.getRange(2, 1, last - 1, 9).getValues();
    const i = rows.findIndex(r => String(r[0]) === id);
    if (i === -1) throw userError_('That change was not found.');
    const h = rows[i];
    schoolName = String(h[2]);
    field = REG_FIELDS.find(f => f.key === h[3]);
    if (!field) throw userError_('That change cannot be undone.');
    if (h[8] === true) throw userError_('That change was already undone.');
    const school = scopedSchools_(user).find(s => s.name === schoolName);
    if (!school) throw userError_('You can only undo changes for your own school.');

    const sheet = dataSheet_('Registered Info');
    const rowIndex = findRegRow_(sheet, schoolName);
    if (!rowIndex) throw userError_('That change was not found.');
    const colIndex = 2 + REG_FIELDS.indexOf(field);
    const asText = v => (v instanceof Date ? dateOnly_(v) : String(v == null ? '' : v));
    const cell = sheet.getRange(rowIndex, colIndex).getValue();
    const oldVal = asText(h[4]);
    const newVal = asText(h[5]);
    if (asText(cell) !== newVal) throw userError_(field.label + ' has changed again since then. Undo the newer change first.');

    const now = new Date();
    sheet.getRange(rowIndex, colIndex).setValue(oldVal);
    sheet.getRange(rowIndex, REG_FIELDS.length + 2, 1, 2).setValues([[now, user.email]]);
    hist.getRange(i + 2, 9).setValue(true);
    hist.appendRow([Utilities.getUuid(), now, schoolName, field.key, newVal, oldVal, user.email, user.name, false]);
  } finally {
    lock.releaseLock();
  }

  logActivity_(schoolName, 'SA', 'Change undone: ' + field.label, user.name);
  return { registered: readRegisteredInfo_(schoolName), history: readHistory_(schoolName, 20) };
}

function apiAddContract_(user, payload) {
  if (user.role !== 'Manager') throw userError_('Only Managers can add contracts.');
  const name = cleanText_(payload.school, 200);
  if (name.length < 3) throw userError_('Enter the school name.');
  // An existing school, or a new contract-only school (for example a new lease).
  const school = getSnapshot_().schools.find(s => normalize_(s.name) === normalize_(name)) || { name: name };
  const type = payload.type === 'Lease' ? 'Lease' : 'Rental';

  const start = /^\d{4}-\d{2}-\d{2}$/.test(payload.start || '') ? new Date(payload.start + 'T00:00:00') : null;
  const end = /^\d{4}-\d{2}-\d{2}$/.test(payload.end || '') ? new Date(payload.end + 'T00:00:00') : null;
  if (!start || !end) throw userError_('Start and end dates are required.');
  if (end < start) throw userError_('The end date must be after the start date.');
  const pdf = cleanText_(payload.pdf, 500);
  if (pdf && !/^https:\/\//i.test(pdf)) throw userError_('The PDF link must start with https://');

  const sheet = contractsSheet_();
  sheet.appendRow([school.name, start, end, pdf, type, 'Added in Pangia']);
  sheet.getRange(sheet.getLastRow(), 2, 1, 2).setNumberFormat('yyyy-mm-dd');

  const fmt = d => Utilities.formatDate(d, Session.getScriptTimeZone(), 'MMM yyyy');
  logActivity_(school.name, 'CT', 'Contract added, ' + fmt(start) + ' to ' + fmt(end), user.name);
  dataSheet_('History').appendRow([Utilities.getUuid(), new Date(), school.name, 'contract:end', '',
    Utilities.formatDate(end, Session.getScriptTimeZone(), 'yyyy-MM-dd') + ' (new ' + type.toLowerCase() + ' contract added)', user.email, user.name, false]);
  patchSnapshotContracts_();
  return apiBootstrap_(user);
}

function apiRefresh_(user) {
  if (user.role !== 'Manager') throw userError_('Only Managers can refresh the directory.');
  refreshSnapshot();
  return apiBootstrap_(user);
}

/* ------------------------------------------------------------------ */
/* Registered info, history and activity storage                       */
/* ------------------------------------------------------------------ */

function findRegRow_(sheet, schoolName) {
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const names = sheet.getRange(2, 1, last - 1, 1).getValues();
  const i = names.findIndex(r => normalize_(r[0]) === normalize_(schoolName));
  return i === -1 ? 0 : i + 2;
}

function rowToReg_(row) {
  const out = {};
  REG_FIELDS.forEach((f, i) => { out[f.key] = f.type === 'date' ? dateOnly_(row[i + 1]) : String(row[i + 1] == null ? '' : row[i + 1]); });
  out.updatedAt = iso_(row[REG_FIELDS.length + 1]);
  out.updatedBy = String(row[REG_FIELDS.length + 2] || '');
  return out;
}

function readRegisteredInfo_(schoolName) {
  const sheet = dataSheet_('Registered Info');
  const rowIndex = findRegRow_(sheet, schoolName);
  if (!rowIndex) return null;
  return rowToReg_(sheet.getRange(rowIndex, 1, 1, REG_FIELDS.length + 3).getValues()[0]);
}

function readHistory_(schoolName, limit, kind) {
  const sheet = dataSheet_('History');
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const kindOf = f => { const m = String(f).match(/^(contract|contact|storage):/); return m ? m[1] : 'reg'; };
  const want = kind || 'reg';
  return sheet.getRange(2, 1, last - 1, 9).getValues()
    .filter(r => normalize_(r[2]) === normalize_(schoolName) && kindOf(r[3]) === want)
    .map(r => {
      let label;
      if (want === 'contact' || want === 'storage') {
        // Stored as contact:<field>:<name> or storage:<field>:<name>
        const parts = String(r[3]).split(':');
        const cf = (want === 'contact' ? CONTACT_FIELDS : STORAGE_FIELDS).find(x => x.key === parts[1]);
        label = (cf ? cf.label : parts[1]) + ' for ' + parts.slice(2).join(':');
      } else {
        const f = REG_FIELDS.concat(CONTRACT_FIELDS).find(x => x.key === r[3]);
        label = f ? f.label : String(r[3]);
      }
      return {
        id: String(r[0]), at: iso_(r[1]), field: label,
        oldValue: r[4] instanceof Date ? dateOnly_(r[4]) : String(r[4]),
        newValue: r[5] instanceof Date ? dateOnly_(r[5]) : String(r[5]),
        by: String(r[7] || r[6]), undone: r[8] === true
      };
    })
    .reverse()
    .slice(0, limit || 20);
}

function logActivity_(school, tag, text, actor) {
  try {
    dataSheet_('Activity').appendRow([new Date(), school || '', tag, text, actor || 'Pangia']);
  } catch (e) {
    console.warn('Activity log failed: ' + e);
  }
}

function readActivity_(limit) {
  const sheet = dataSheet_('Activity');
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const n = Math.min(limit || 20, last - 1);
  return sheet.getRange(last - n + 1, 1, n, 5).getValues().reverse().map(r => ({
    at: iso_(r[0]), school: String(r[1] || ''), tag: String(r[2] || ''), text: String(r[3] || ''), actor: String(r[4] || '')
  }));
}

function notifyManagers_(subject, htmlBody) {
  try {
    const to = readUsers_().filter(u => u.role === 'Manager' && u.status === 'Active').map(u => u.email);
    if (to.length === 0) return;
    MailApp.sendEmail({ to: to.join(','), subject: subject, htmlBody: htmlBody, name: 'Pangia' });
  } catch (e) {
    console.warn('Manager email failed: ' + e);
  }
}

/* ------------------------------------------------------------------ */
/* Contract rows, documents and edits                                  */
/* ------------------------------------------------------------------ */

function contractDocsSheet_() {
  const files = pangiaFolder_().getFilesByName(CONFIG.DATA_SHEET_NAME);
  if (!files.hasNext()) throw userError_('Pangia data sheet is missing. Run setupPangiaV2() first.');
  const ss = SpreadsheetApp.openById(files.next().getId());
  let sheet = ss.getSheetByName('Contract Docs');
  if (!sheet) {
    sheet = ss.insertSheet('Contract Docs');
    sheet.getRange(1, 1, 1, 6).setValues([['School', 'Title', 'Kind', 'Type', 'URL', 'Signed']])
      .setBackground('#054D80').setFontColor('#ffffff').setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readContractDocs_(schoolName) {
  const sheet = contractDocsSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 6).getValues()
    .filter(r => normalize_(r[0]) === normalize_(schoolName) && /^https:\/\//i.test(String(r[4])))
    .map(r => ({ title: String(r[1]), kind: String(r[2]), type: String(r[3]), url: String(r[4]), signed: r[5] === 'Yes' }))
    .sort((a, b) => b.title.localeCompare(a.title));
}

/** Every contract period on file for one school, newest end date first. */
function readContractRows_(schoolName) {
  const sheet = contractsSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 6).getValues()
    .map((r, i) => ({ r: r, row: i + 2 }))
    .filter(x => normalize_(x.r[0]) === normalize_(schoolName))
    .map(x => {
      const st = contractStatus_(x.r[1], x.r[2]);
      return {
        row: x.row, start: dateOnly_(x.r[1]), end: dateOnly_(x.r[2]),
        pdf: /^https:\/\//i.test(String(x.r[3] || '')) ? String(x.r[3]) : '',
        type: String(x.r[4] || ''), note: String(x.r[5] || ''),
        status: st ? st.status : 'Incomplete', daysLeft: st ? st.daysLeft : null
      };
    })
    .sort((a, b) => String(b.end).localeCompare(String(a.end)));
}

function apiUpdateContract_(user, payload) {
  if (user.role !== 'Manager') throw userError_('Only Managers can edit contracts.');
  const row = Number(payload.row);
  const schoolName = cleanText_(payload.school, 200);
  const sheet = contractsSheet_();
  if (!row || row < 2 || row > sheet.getLastRow()) throw userError_('That contract was not found.');

  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  if (!isDate(payload.start) || !isDate(payload.end)) throw userError_('Start and end dates are required.');
  if (payload.end < payload.start) throw userError_('The end date must be after the start date.');
  const pdf = cleanText_(payload.pdf, 500);
  if (pdf && !/^https:\/\//i.test(pdf)) throw userError_('The PDF link must start with https://');
  const next = {
    'contract:start': payload.start, 'contract:end': payload.end, 'contract:pdf': pdf,
    'contract:type': payload.type === 'Lease' ? 'Lease' : 'Rental', 'contract:note': cleanText_(payload.note, 300)
  };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  const changed = [];
  try {
    const cur = sheet.getRange(row, 1, 1, 6).getValues()[0];
    if (normalize_(cur[0]) !== normalize_(schoolName)) throw userError_('That contract belongs to another school. Reload and try again.');
    const now = new Date();
    const hist = dataSheet_('History');
    CONTRACT_FIELDS.forEach(f => {
      const before = f.col <= 3 ? dateOnly_(cur[f.col - 1]) : String(cur[f.col - 1] || '');
      const after = next[f.key];
      if (before === after) return;
      changed.push(f.label);
      const value = f.col <= 3 ? new Date(after + 'T00:00:00') : after;
      sheet.getRange(row, f.col).setValue(value);
      if (f.col <= 3) sheet.getRange(row, f.col).setNumberFormat('yyyy-mm-dd');
      hist.appendRow([Utilities.getUuid(), now, String(cur[0]), f.key, before, after, user.email, user.name, false]);
    });
  } finally {
    lock.releaseLock();
  }
  if (changed.length) {
    logActivity_(schoolName, 'CT', 'Contract updated: ' + changed.join(', '), user.name);
    patchSnapshotContracts_();
  }
  return { changed: changed.length, school: apiSchool_(user, { name: schoolName }), boot: apiBootstrap_(user) };
}

/**
 * Re-reads only the Contracts sheet and updates the saved directory,
 * so contract changes show up in seconds instead of a full rebuild.
 */
function patchSnapshotContracts_() {
  const snap = getSnapshot_();
  const contracts = readContracts_();
  const used = {};
  const prevOnly = {};
  const schools = [];
  snap.schools.forEach(s => {
    if (s.contractOnly) { prevOnly[s.key] = s; return; }
    const k = findKeyByName_(contracts, s.name);
    s.contract = k ? contracts[k] : null;
    if (k) used[k] = true;
    s.health = health_(s);
    schools.push(s);
  });
  Object.keys(contracts).forEach(key => {
    if (used[key] || isHidden_(contracts[key].school)) return;
    const prev = prevOnly[key] || {};
    const s = {
      name: contracts[key].school, key: key, contractOnly: true,
      cmLogUrl: '', deliveryLogUrl: prev.deliveryLogUrl || '', collectionLogUrl: prev.collectionLogUrl || '',
      openTasks: null, products: prev.products || [], ordered: prev.ordered == null ? null : prev.ordered,
      inStock: prev.inStock == null ? null : prev.inStock, stockStatus: prev.stockStatus || null, contract: contracts[key]
    };
    s.health = health_(s);
    schools.push(s);
  });
  schools.sort((a, b) => a.name.localeCompare(b.name));
  snap.schools = schools;
  const json = JSON.stringify(snap);
  const files = pangiaFolder_().getFilesByName(CONFIG.SNAPSHOT_FILE_NAME);
  if (files.hasNext()) files.next().setContent(json);
  if (json.length < 95000) CacheService.getScriptCache().put('snapshot_v2', json, 1200);
}

/* ------------------------------------------------------------------ */
/* Daily renewal reminders (60 and 30 days before a contract ends)     */
/* ------------------------------------------------------------------ */

function sendRenewalReminders() {
  const contracts = readContracts_();
  const sent = dataSheet_('Reminders');
  const last = sent.getLastRow();
  const done = new Set(last < 2 ? [] : sent.getRange(2, 1, last - 1, 3).getValues().map(r => normalize_(r[0]) + '|' + dateOnly_(r[1]) + '|' + r[2]));
  const days = CONFIG.REMINDER_DAYS.slice().sort((a, b) => b - a);

  Object.keys(contracts).forEach(key => {
    const c = contracts[key];
    if (c.status !== 'Active' && c.status !== 'Renewing soon') return;
    days.forEach((d, i) => {
      const lower = days[i + 1] || 0;
      if (c.daysLeft > d || c.daysLeft <= lower) return;
      const endDay = c.end.slice(0, 10);
      const id = key + '|' + endDay + '|' + d;
      if (done.has(id)) return;

      notifyManagers_('Pangia: ' + c.school + ' contract ends in ' + c.daysLeft + ' days',
        '<p>The contract with <b>' + escapeHtml_(c.school) + '</b> ends on <b>' + escapeHtml_(endDay) + '</b> (' + c.daysLeft + ' days from today).</p>' +
        '<p><a href="' + CONFIG.APP_URL + '/#/school/' + encodeURIComponent(c.school) + '">Open in Pangia</a></p>');
      sent.appendRow([c.school, endDay, d, new Date()]);
      logActivity_(c.school, 'CT', d + '-day renewal reminder emailed', 'Pangia');
      done.add(id);
    });
  });
}

/* ------------------------------------------------------------------ */
/* One-time setup                                                      */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* School contacts                                                     */
/* ------------------------------------------------------------------ */

function contactsSheet_() {
  return ensureTab_('Contacts', MASTER_TABS['Contacts']);
}

/** Every contact on file. Cached for 10 minutes and cleared on each save. */
function readContacts_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('contacts_v1');
  if (hit) return JSON.parse(hit);
  const sheet = contactsSheet_();
  const last = sheet.getLastRow();
  const list = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 11).getValues()
    .filter(r => r[0] && r[1])
    .map(r => ({
      id: String(r[0]), school: String(r[1]), role: String(r[2] || 'Other'), name: String(r[3] || ''), title: String(r[4] || ''),
      email: String(r[5] || ''), phone: String(r[6] || ''), status: String(r[7] || 'Active') === 'Inactive' ? 'Inactive' : 'Active',
      review: String(r[8] || ''), updatedAt: iso_(r[9]), updatedBy: String(r[10] || '')
    }));
  const json = JSON.stringify(list);
  if (json.length < 95000) cache.put('contacts_v1', json, 600);
  return list;
}

/** Contacts a person may see. Only Managers see inactive contacts and review notes. */
function contactsFor_(user) {
  const rank = r => { const i = CONTACT_ROLES.indexOf(r); return i === -1 ? 99 : i; };
  const all = can_(user, 'directory');
  const edit = can_(user, 'contacts.edit');
  const review = can_(user, 'contacts.review');
  return readContacts_()
    .filter(ct => (edit || ct.status === 'Active') && (all || inScope_(user, ct.school)))
    .map(ct => {
      const o = { id: ct.id, school: ct.school, role: ct.role, name: ct.name, title: ct.title, email: ct.email, phone: ct.phone, status: ct.status };
      if (review) o.review = ct.review;
      if (edit) { o.updatedAt = ct.updatedAt; o.updatedBy = ct.updatedBy; }
      return o;
    })
    .sort((a, b) => a.school.localeCompare(b.school) || rank(a.role) - rank(b.role) || a.name.localeCompare(b.name));
}

function apiSaveContact_(user, payload) {
  if (!can_(user, 'contacts.edit')) throw userError_('Your role cannot add or edit contacts.');
  const schoolName = cleanText_(payload.school, 200);
  if (schoolName.length < 3) throw userError_('Pick a school for this contact.');
  const next = {
    role: CONTACT_ROLES.indexOf(payload.role) !== -1 ? payload.role : 'Other',
    name: cleanText_(payload.name, 120),
    title: cleanText_(payload.title, 160),
    email: cleanText_(payload.email, 200).toLowerCase(),
    phone: cleanText_(payload.phone, 60),
    status: payload.status === 'Inactive' ? 'Inactive' : 'Active'
  };
  if (!next.name) throw userError_('Enter the contact\'s name.');
  if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) throw userError_('Please enter a valid email address.');
  if (!next.email && !next.phone) throw userError_('Add an email or a phone number.');

  const id = cleanText_(payload.id, 64);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  const changed = [];
  try {
    const sheet = contactsSheet_();
    const hist = dataSheet_('History');
    const now = new Date();
    if (!id) {
      next.review = '';
      sheet.appendRow([Utilities.getUuid(), schoolName, next.role, next.name, next.title, next.email, next.phone, next.status, '', now, user.email]);
      hist.appendRow([Utilities.getUuid(), now, schoolName, 'contact:name:' + next.name, '', next.name + ' (added)', user.email, user.name, false]);
      changed.push('added');
    } else {
      const last = sheet.getLastRow();
      const ids = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]));
      const i = ids.indexOf(id);
      if (i === -1) throw userError_('That contact was not found. Reload and try again.');
      const row = i + 2;
      const cur = sheet.getRange(row, 1, 1, 11).getValues()[0];
      next.review = payload.reviewed ? '' : String(cur[8] || '');
      if (normalize_(cur[1]) !== normalize_(schoolName)) {
        hist.appendRow([Utilities.getUuid(), now, String(cur[1]), 'contact:school:' + next.name, String(cur[1]), schoolName, user.email, user.name, false]);
        sheet.getRange(row, 2).setValue(schoolName);
        changed.push('School');
      }
      CONTACT_FIELDS.forEach(f => {
        const before = String(cur[f.col - 1] == null ? '' : cur[f.col - 1]);
        const after = next[f.key];
        if (before === after) return;
        sheet.getRange(row, f.col).setValue(after);
        hist.appendRow([Utilities.getUuid(), now, schoolName, 'contact:' + f.key + ':' + next.name, before, after || (f.key === 'review' ? 'Reviewed' : ''), user.email, user.name, false]);
        changed.push(f.label);
      });
      if (changed.length) sheet.getRange(row, 10, 1, 2).setValues([[now, user.email]]);
    }
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove('contacts_v1');
  if (changed.length) {
    logActivity_(schoolName, 'CO', id ? 'Contact updated: ' + next.name : 'Contact added: ' + next.name, user.name);
  }
  return { changed: changed.length, contacts: contactsFor_(user), school: scopedSchools_(user).some(s => s.name === schoolName) ? apiSchool_(user, { name: schoolName }) : null };
}

/* ------------------------------------------------------------------ */
/* School profile: address, pricing, dorms, website listing            */
/* ------------------------------------------------------------------ */

/** All reference data from the master workbook, keyed by school. Cached 30 minutes. */
function readMaster_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('master_v1');
  if (hit) return JSON.parse(hit);
  const ss = dataSpreadsheet_();
  const read = (name, width) => {
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues().filter(r => r[0]);
  };
  const out = { profiles: {}, pricing: {}, dorms: {}, flags: {} };
  const push = (map, school, item) => { const k = normalize_(school); (map[k] = map[k] || []).push(item); };
  const t = v => String(v == null ? '' : v).trim();
  read('School Profile', 21).forEach(r => {
    out.profiles[normalize_(r[0])] = {
      status: t(r[1]), code: t(r[2]), products: t(r[3]), service: t(r[4]), requirements: t(r[5]), regulations: t(r[6]),
      website: t(r[7]), housingUrl: t(r[8]), listingUrl: t(r[9]), listingNotes: t(r[10]),
      attention: t(r[11]), address1: t(r[12]), address2: t(r[13]), city: t(r[14]), state: t(r[15]), zip: t(r[16]),
      rackStock: t(r[17]), posterStock: t(r[18]), rackShipped: t(r[19]), posterShipped: t(r[20])
    };
  });
  read('Pricing', 5).forEach(r => push(out.pricing, r[0], { product: t(r[1]), regular: num_(r[2]), earlyBird: num_(r[3]), notes: t(r[4]) }));
  read('Dorms', 2).forEach(r => push(out.dorms, r[0], t(r[1])));
  read('Data Flags', 4).forEach(r => push(out.flags, r[0], { area: t(r[1]), issue: t(r[2]), action: t(r[3]) }));
  const json = JSON.stringify(out);
  if (json.length < 95000) cache.put('master_v1', json, 1800);
  return out;
}

function profileFor_(schoolName, user) {
  const role = user.role;
  const m = readMaster_();
  const k = normalize_(schoolName);
  const p = m.profiles[k] || null;
  const out = { pricing: m.pricing[k] || [], dorms: m.dorms[k] || [] };
  if (p) {
    out.address = { attention: p.attention, line1: p.address1, line2: p.address2, city: p.city, state: p.state, zip: p.zip };
    out.website = p.website;
    out.housingUrl = p.housingUrl;
    out.products = p.products;
    out.service = p.service;
    if (role !== 'School Admin') {
      out.code = p.code;
      out.listingUrl = p.listingUrl;
      out.requirements = p.requirements;
      out.regulations = p.regulations;
      out.marketing = { rackStock: p.rackStock, posterStock: p.posterStock, rackShipped: p.rackShipped, posterShipped: p.posterShipped };
    }
    if (can_(user, 'listing')) {
      out.partnerStatus = p.status;
      out.listingNotes = p.listingNotes;
    }
  }
  if (!can_(user, 'pricing')) delete out.pricing;
  if (role === 'Manager') out.flags = m.flags[k] || [];
  return out;
}

/** Clears cached contacts and profile data, for example after editing the sheet by hand. */
function clearPangiaCaches() {
  CacheService.getScriptCache().removeAll(['contacts_v1', 'master_v1', 'geo_v1', 'assets_v1', 'sales_v1', 'inv_v1']);
  Logger.log('Contact and profile caches cleared.');
}

/* ------------------------------------------------------------------ */
/* Map locations and storage                                           */
/* ------------------------------------------------------------------ */

/** Locations and storage rows, cached for 10 minutes and cleared on each save. */
function readGeo_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('geo_v1');
  if (hit) return JSON.parse(hit);
  const ss = dataSpreadsheet_();
  const t = v => String(v == null ? '' : v).trim();
  const n = v => { const x = Number(v); return v === '' || v == null || !isFinite(x) ? null : x; };
  const rows = (name, width) => {
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
  };
  const out = {
    locations: rows('Locations', 8).filter(r => r[0]).map(r => ({
      school: t(r[0]), program: t(r[1]), address: t(r[2]), city: t(r[3]), state: t(r[4]), zip: t(r[5]), lat: n(r[6]), lng: n(r[7])
    })),
    storage: rows('Storage', 23).filter(r => r[0] && r[1]).map(r => {
      const o = { id: t(r[0]), school: t(r[1]) };
      STORAGE_FIELDS.forEach(f => { o[f.key] = r[f.col - 1] instanceof Date ? dateOnly_(r[f.col - 1]) : t(r[f.col - 1]); });
      o.status = o.status === 'Closed' ? 'Closed' : 'Active';
      o.lat = n(r[19]); o.lng = n(r[20]);
      o.updatedAt = r[21] instanceof Date ? iso_(r[21]) : t(r[21]);
      o.updatedBy = t(r[22]);
      return o;
    })
  };
  const json = JSON.stringify(out);
  if (json.length < 95000) cache.put('geo_v1', json, 600);
  return out;
}

/** Map pins. Pangia schools carry their name exactly as in the directory, so the map can link to them. */
function locationsFor_(user, visibleNames) {
  const all = can_(user, 'directory');
  const visible = {};
  (visibleNames || []).forEach(nm => { visible[normalize_(nm)] = nm; });
  const pangia = {};
  getSnapshot_().schools.forEach(s => { pangia[normalize_(s.name)] = s.name; });
  return readGeo_().locations
    .filter(l => l.lat != null && l.lng != null)
    .filter(l => all || visible[normalize_(l.school)])
    .map(l => Object.assign({}, l, { inPangia: !!pangia[normalize_(l.school)] }));
}

function storageFor_(user) {
  const all = can_(user, 'directory');
  return readGeo_().storage
    .filter(st => all || inScope_(user, st.school))
    .filter(st => st.status === 'Active' || can_(user, 'storage.edit'))
    .map(st => {
      const o = { id: st.id, school: st.school, status: st.status, lat: st.lat, lng: st.lng, updatedAt: st.updatedAt };
      STORAGE_FIELDS.forEach(f => { if (!f.cap || can_(user, f.cap)) o[f.key] = st[f.key]; });
      return o;
    });
}

/** Returns [lat, lng] for an address, or null. Uses Google's geocoder in Apps Script. */
function geocode_(address) {
  if (!address) return null;
  try {
    const res = Maps.newGeocoder().setRegion('us').geocode(address);
    if (res && res.status === 'OK' && res.results.length) {
      const loc = res.results[0].geometry.location;
      return [loc.lat, loc.lng];
    }
  } catch (e) {
    console.warn('Geocode failed for ' + address + ': ' + e);
  }
  return null;
}

function apiSaveStorage_(user, payload) {
  if (!can_(user, 'storage.edit')) throw userError_('Your role cannot add or edit storage locations.');
  const schoolName = cleanText_(payload.school, 200);
  if (schoolName.length < 3) throw userError_('Pick a school for this storage location.');
  const next = {};
  STORAGE_FIELDS.forEach(f => { next[f.key] = cleanText_(payload[f.key], f.max); });
  if (STORAGE_TYPES.indexOf(next.type) === -1) next.type = 'Other';
  next.status = next.status === 'Closed' ? 'Closed' : 'Active';
  if (!next.company && !next.address) throw userError_('Add the storage company or the address.');
  if (next.website && !/^https:\/\//i.test(next.website)) next.website = /^[a-z0-9.-]+\.[a-z]{2,}/i.test(next.website) ? 'https://' + next.website.replace(/^http:\/\//i, '') : '';
  const label = next.company || next.address;

  const id = cleanText_(payload.id, 64);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  const changed = [];
  let geoNeeded = false;
  let row;
  try {
    const sheet = ensureTab_('Storage', MASTER_TABS['Storage']);
    const hist = dataSheet_('History');
    const now = new Date();
    if (!id) {
      sheet.appendRow([Utilities.getUuid(), schoolName].concat(STORAGE_FIELDS.map(f => next[f.key])).concat(['', '', now, user.email]));
      row = sheet.getLastRow();
      hist.appendRow([Utilities.getUuid(), now, schoolName, 'storage:company:' + label, '', label + ' (added)', user.email, user.name, false]);
      changed.push('added');
      geoNeeded = true;
    } else {
      const last = sheet.getLastRow();
      const ids = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]));
      const i = ids.indexOf(id);
      if (i === -1) throw userError_('That storage location was not found. Reload and try again.');
      row = i + 2;
      const cur = sheet.getRange(row, 1, 1, 23).getValues()[0];
      if (normalize_(cur[1]) !== normalize_(schoolName)) {
        sheet.getRange(row, 2).setValue(schoolName);
        hist.appendRow([Utilities.getUuid(), now, String(cur[1]), 'storage:school:' + label, String(cur[1]), schoolName, user.email, user.name, false]);
        changed.push('School');
      }
      STORAGE_FIELDS.forEach(f => {
        const before = cur[f.col - 1] instanceof Date ? dateOnly_(cur[f.col - 1]) : String(cur[f.col - 1] == null ? '' : cur[f.col - 1]);
        const after = next[f.key];
        if (before === after) return;
        sheet.getRange(row, f.col).setValue(after);
        // Codes are recorded as changed, never written into the history itself.
        const secret = f.cap === 'storage.access';
        hist.appendRow([Utilities.getUuid(), now, schoolName, 'storage:' + f.key + ':' + label, secret && before ? '(hidden)' : before, secret ? '(updated)' : after, user.email, user.name, false]);
        changed.push(f.label);
        if (['address', 'city', 'state', 'zip'].indexOf(f.key) !== -1) geoNeeded = true;
      });
      if (changed.length) sheet.getRange(row, 22, 1, 2).setValues([[now, user.email]]);
    }
    if (geoNeeded) {
      const ll = geocode_([next.address, next.city, next.state, next.zip].filter(Boolean).join(', '));
      sheet.getRange(row, 20, 1, 2).setValues([ll ? ll : ['', '']]);
    }
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove('geo_v1');
  if (changed.length) logActivity_(schoolName, 'ST', (id ? 'Storage updated: ' : 'Storage added: ') + label, user.name);
  return {
    changed: changed.length, storage: storageFor_(user), locations: can_(user, 'map') ? locationsFor_(user, scopedSchools_(user).map(s => s.name)) : undefined,
    school: scopedSchools_(user).some(s => s.name === schoolName) ? apiSchool_(user, { name: schoolName }) : null
  };
}

/** Run from the editor to fill in map coordinates for any location or storage row that is missing them. */
function geocodeMissing() {
  const ss = dataSpreadsheet_();
  let done = 0, failed = [];
  const started = Date.now();
  [['Locations', 3, 7, 9], ['Storage', 5, 20, null]].forEach(spec => {
    const sh = ss.getSheetByName(spec[0]);
    if (!sh || sh.getLastRow() < 2) return;
    const width = sh.getLastColumn();
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
    rows.forEach((r, i) => {
      if (Date.now() - started > 300000) return;
      if (r[spec[2] - 1] !== '' && r[spec[2]] !== '') return;
      const addrCol = spec[1] - 1;
      const name = spec[0] === 'Locations' ? r[0] : '';
      const parts = [r[addrCol], r[addrCol + 1], r[addrCol + 2], r[addrCol + 3]].map(String).filter(x => x.trim());
      let query = parts.join(', ');
      if (spec[0] === 'Locations' && !String(r[addrCol]).trim()) query = [name].concat(parts).join(', ');
      let ll = geocode_(query);
      if (!ll && name) ll = geocode_([name, r[addrCol + 2]].filter(Boolean).join(', '));
      if (ll) {
        sh.getRange(i + 2, spec[2], 1, 2).setValues([ll]);
        if (spec[3]) sh.getRange(i + 2, spec[3]).setValue(query);
        done++;
      } else {
        failed.push(spec[0] + ': ' + (name || r[3] || query));
      }
      Utilities.sleep(120);
    });
  });
  CacheService.getScriptCache().remove('geo_v1');
  Logger.log('Placed ' + done + ' locations on the map.' + (failed.length ? '\nCould not find:\n  ' + failed.join('\n  ') : ''));
}

/* ------------------------------------------------------------------ */
/* Asset Library                                                       */
/* ------------------------------------------------------------------ */

function assetsSheet_() {
  return ensureTab_('Assets', MASTER_TABS['Assets']);
}

/** Every library row. Cached for 10 minutes and cleared on each save or sync. */
function readAssets_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('assets_v1');
  if (hit) return JSON.parse(hit);
  const sheet = assetsSheet_();
  const last = sheet.getLastRow();
  const t = v => v instanceof Date ? iso_(v) : String(v == null ? '' : v).trim();
  const list = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 16).getValues()
    .filter(r => r[0] && r[1] && r[7])
    .map(r => ({
      id: t(r[0]), title: t(r[1]), category: t(r[2]) || 'Other', audience: t(r[3]) || 'Internal', product: t(r[4]), format: t(r[5]),
      source: t(r[6]), url: t(r[7]), description: t(r[8]),
      access: t(r[9]).split(',').map(x => x.trim()).filter(Boolean), tags: t(r[10]),
      status: t(r[11]) === 'Archived' ? 'Archived' : 'Active', addedAt: t(r[12]), addedBy: t(r[13]), updatedAt: t(r[14]), driveId: t(r[15])
    }));
  const json = JSON.stringify(list);
  if (json.length < 95000) cache.put('assets_v1', json, 600);
  return list;
}

/** Files a person may open. Restricted files are only listed for the roles named on them. */
function assetsFor_(user) {
  const edit = can_(user, 'assets.edit');
  return readAssets_()
    .filter(a => (edit || a.status === 'Active') && (user.role === 'Manager' || a.access.length === 0 || a.access.indexOf(user.role) !== -1))
    .map(a => { const o = Object.assign({}, a); delete o.driveId; return o; })
    .sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
}

function formatFromUrl_(url, title) {
  const m = String(title || '').match(/\.([a-z0-9]{2,5})$/i) || String(url || '').split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
  if (m) return m[1].toUpperCase();
  if (/docs\.google\.com\/document/.test(url)) return 'GDOC';
  if (/docs\.google\.com\/spreadsheets/.test(url)) return 'GSHEET';
  if (/docs\.google\.com\/presentation/.test(url)) return 'GSLIDES';
  if (/canva\.com/.test(url)) return 'CANVA';
  if (/drive\.google\.com\/drive\/folders/.test(url)) return 'FOLDER';
  return 'LINK';
}

function sourceFromUrl_(url) {
  if (/sharepoint\.com|onedrive/i.test(url)) return 'SharePoint';
  if (/google\.com/i.test(url)) return 'Google Drive';
  if (/canva\.com/i.test(url)) return 'Canva';
  return 'Link';
}

function apiSaveAsset_(user, payload) {
  if (!can_(user, 'assets.edit')) throw userError_('Only Managers can add or edit library files.');
  const next = {
    title: cleanText_(payload.title, 200),
    category: ASSET_CATEGORIES.indexOf(payload.category) !== -1 ? payload.category : 'Other',
    audience: ASSET_AUDIENCES.indexOf(payload.audience) !== -1 ? payload.audience : 'Internal',
    product: cleanText_(payload.product, 120),
    url: cleanText_(payload.url, 1500),
    description: cleanText_(payload.description, 600),
    access: (Array.isArray(payload.access) ? payload.access : []).filter(r => ROLES.indexOf(r) !== -1 && r !== 'Manager' && r !== 'School Admin').join(', '),
    tags: cleanText_(payload.tags, 200),
    status: payload.status === 'Archived' ? 'Archived' : 'Active'
  };
  if (!next.title) throw userError_('Give the file a title.');
  if (!/^https:\/\/[^\s"'<>]+$/i.test(next.url)) throw userError_('The link must start with https://');
  next.format = cleanText_(payload.format, 12).toUpperCase() || formatFromUrl_(next.url, next.title);
  next.source = sourceFromUrl_(next.url);

  const id = cleanText_(payload.id, 64);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = assetsSheet_();
    const now = new Date();
    const row = [next.title, next.category, next.audience, next.product, next.format, next.source, next.url, next.description, next.access, next.tags, next.status];
    if (!id) {
      sheet.appendRow([Utilities.getUuid()].concat(row).concat([now, user.email, now, '']));
    } else {
      const last = sheet.getLastRow();
      const ids = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]));
      const i = ids.indexOf(id);
      if (i === -1) throw userError_('That file was not found. Reload and try again.');
      sheet.getRange(i + 2, 2, 1, row.length).setValues([row]);
      sheet.getRange(i + 2, 15).setValue(now);
    }
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove('assets_v1');
  logActivity_('', 'AS', (id ? 'Library file updated: ' : 'Library file added: ') + next.title, user.name);
  return { assets: assetsFor_(user) };
}

/**
 * Adds every file in the Google Drive folders listed on the "Asset Folders"
 * tab to the library, and archives library rows whose file was removed.
 * Runs daily once setupAssetSync() has been run; safe to run by hand.
 */
function syncDriveAssets() {
  ensureTab_('Asset Folders', MASTER_TABS['Asset Folders']);
  const folders = dataSpreadsheet_().getSheetByName('Asset Folders');
  const specs = folders.getLastRow() < 2 ? [] : folders.getRange(2, 1, folders.getLastRow() - 1, 4).getValues().filter(r => String(r[0]).trim());
  const sheet = assetsSheet_();
  const last = sheet.getLastRow();
  const rows = last < 2 ? [] : sheet.getRange(2, 1, last - 1, 16).getValues();
  const byDrive = {};
  rows.forEach((r, i) => { if (r[15]) byDrive[String(r[15])] = i + 2; });
  const seen = {};
  const now = new Date();
  let added = 0, updated = 0, archived = 0;
  const failed = [];

  specs.forEach(spec => {
    const raw = String(spec[0]).trim();
    const m = raw.match(/[-\w]{25,}/);
    if (!m) { failed.push(raw + ' (no folder ID found)'); return; }
    let folder;
    try { folder = DriveApp.getFolderById(m[0]); } catch (e) { failed.push(raw + ' (cannot open it)'); return; }
    const category = ASSET_CATEGORIES.indexOf(String(spec[1]).trim()) !== -1 ? String(spec[1]).trim() : 'Other';
    const audience = ASSET_AUDIENCES.indexOf(String(spec[2]).trim()) !== -1 ? String(spec[2]).trim() : 'Internal';
    const access = String(spec[3] || '').trim();
    const walk = (f, depth) => {
      const files = f.getFiles();
      while (files.hasNext()) {
        const file = files.next();
        const fid = file.getId();
        seen[fid] = true;
        const name = file.getName();
        const title = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_]+/g, ' ').trim();
        const format = formatFromUrl_(file.getUrl(), name);
        if (byDrive[fid]) {
          const r = byDrive[fid];
          sheet.getRange(r, 8).setValue(file.getUrl());
          sheet.getRange(r, 12).setValue('Active');
          sheet.getRange(r, 15).setValue(file.getLastUpdated());
          updated++;
        } else {
          sheet.appendRow([Utilities.getUuid(), title, category, audience, '', format, 'Google Drive', file.getUrl(), '', access, '', 'Active', now, 'Drive sync', file.getLastUpdated(), fid]);
          added++;
        }
      }
      if (depth < 2) { const subs = f.getFolders(); while (subs.hasNext()) walk(subs.next(), depth + 1); }
    };
    walk(folder, 0);
  });
  Object.keys(byDrive).forEach(fid => {
    if (seen[fid]) return;
    sheet.getRange(byDrive[fid], 12).setValue('Archived');
    archived++;
  });
  CacheService.getScriptCache().remove('assets_v1');
  Logger.log('Drive sync: ' + added + ' added, ' + updated + ' updated, ' + archived + ' archived.' + (failed.length ? '\nCould not read:\n  ' + failed.join('\n  ') : ''));
}

/** Run once to sync the Drive folders every morning. */
function setupAssetSync() {
  ensureTab_('Asset Folders', MASTER_TABS['Asset Folders']);
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'syncDriveAssets') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncDriveAssets').timeBased().everyDays(1).atHour(6).create();
  syncDriveAssets();
}

/* ------------------------------------------------------------------ */
/* Finance: billing terms, invoices and tax exemptions                 */
/* ------------------------------------------------------------------ */

function ymd_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function parseYmd_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? new Date(s + 'T12:00:00') : null; }
function addMonths_(d, n) { const x = new Date(d.getTime()); const day = x.getDate(); x.setDate(1); x.setMonth(x.getMonth() + n); x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; }
function money_(v) { const n = Number(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? Math.round(n * 100) / 100 : 0; }

function finRows_(tab, width) {
  const sh = ensureTab_(tab, MASTER_TABS[tab]);
  const last = sh.getLastRow();
  return { sheet: sh, rows: last < 2 ? [] : sh.getRange(2, 1, last - 1, width).getValues() };
}

function contractKey_(school, start, end) {
  return normalize_(school) + '|' + dateOnly_(start) + '|' + dateOnly_(end);
}

/** Every lease contract on file, newest first. */
function leaseContracts_() {
  const sheet = contractsSheet_();
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 6).getValues()
    .filter(r => r[0] && String(r[4]).trim() === 'Lease' && r[1] && r[2])
    .map(r => {
      const st = contractStatus_(r[1], r[2]);
      return { key: contractKey_(r[0], r[1], r[2]), school: String(r[0]).trim(), start: dateOnly_(r[1]), end: dateOnly_(r[2]), status: st ? st.status : 'Incomplete' };
    })
    .sort((a, b) => String(b.end).localeCompare(String(a.end)));
}

function readTerms_() {
  return finRows_('Billing Terms', 14).rows.filter(r => r[0]).map(r => ({
    id: String(r[0]), contractKey: String(r[1]), school: String(r[2]), start: dateOnly_(r[3]), end: dateOnly_(r[4]), amount: money_(r[5]),
    frequency: String(r[6] || 'Annual'), firstBill: dateOnly_(r[7]), terms: String(r[8] || 'Net 30'), item: String(r[9] || 'Lease payment'),
    po: String(r[10] || ''), memo: String(r[11] || ''), updatedAt: iso_(r[12])
  }));
}

function readCustomers_() {
  const out = {};
  finRows_('Billing Customers', 6).rows.filter(r => r[0]).forEach(r => {
    out[normalize_(r[0])] = { school: String(r[0]), qbName: String(r[1] || ''), billToName: String(r[2] || ''), billToEmail: String(r[3] || ''), terms: String(r[4] || '') };
  });
  return out;
}

function readInvoices_() {
  return finRows_('Invoices', 25).rows.filter(r => r[0]).map(r => {
    let lines = [];
    try { lines = JSON.parse(String(r[9] || '[]')); } catch (e) { lines = []; }
    return {
      id: String(r[0]), ref: String(r[1]), school: String(r[2]), customer: String(r[3]), type: String(r[4]), po: String(r[5] || ''),
      date: dateOnly_(r[6]), due: dateOnly_(r[7]), terms: String(r[8] || ''), lines: lines, subtotal: money_(r[10]), taxable: r[11] === 'Y',
      taxRate: Number(r[12]) || 0, tax: money_(r[13]), total: money_(r[14]), status: String(r[15] || 'Draft'), qbNumber: String(r[16] || ''),
      sentAt: dateOnly_(r[17]), paidAt: dateOnly_(r[18]), memo: String(r[19] || ''), period: String(r[20] || ''), termsId: String(r[21] || ''),
      createdAt: iso_(r[22]), createdBy: String(r[23] || ''), updatedAt: iso_(r[24])
    };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.ref.localeCompare(a.ref));
}

function readExemptions_() {
  return finRows_('Tax Exemptions', 10).rows.filter(r => r[0]).map(r => ({
    id: String(r[0]), school: String(r[1]), state: String(r[2] || ''), status: String(r[3] || 'Requested'), link: String(r[4] || ''),
    number: String(r[5] || ''), expires: dateOnly_(r[6]), notes: String(r[7] || ''), updatedAt: iso_(r[8])
  }));
}

function periodLabel_(freq, d) {
  const mon = Utilities.formatDate(d, Session.getScriptTimeZone(), 'MMM yyyy');
  if (freq === 'Monthly') return mon;
  if (freq === 'Quarterly') return 'Quarter from ' + mon;
  if (freq === 'Per semester') return (d.getMonth() >= 5 ? 'Fall ' + d.getFullYear() : 'Spring ' + d.getFullYear());
  if (freq === 'Annual') return d.getFullYear() + '-' + String(d.getFullYear() + 1).slice(2) + ' year';
  return 'One-time';
}

/** Lease invoices that should be prepared now: billed within the next 30 days or already past, and not yet invoiced. */
function leaseDue_(terms, invoices) {
  const done = {};
  invoices.forEach(i => { if (i.termsId && i.status !== 'Void') done[i.termsId + '|' + i.period] = true; });
  const horizon = new Date(Date.now() + 30 * 86400000);
  const out = [];
  terms.forEach(t => {
    const first = parseYmd_(t.firstBill);
    const end = parseYmd_(t.end);
    if (!first || !t.amount) return;
    const step = BILL_FREQUENCIES[t.frequency];
    let d = first;
    for (let n = 0; n < 240; n++) {
      if (d > horizon || (end && d > end)) break;
      const period = periodLabel_(t.frequency, d);
      if (!done[t.id + '|' + period]) out.push({ termsId: t.id, school: t.school, period: period, billDate: ymd_(d), amount: t.amount, frequency: t.frequency, late: d < new Date() });
      if (!step) break;
      d = addMonths_(d, step);
    }
  });
  return out.sort((a, b) => a.billDate.localeCompare(b.billDate));
}

function apiFinance_(user) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can open Finance.');
  const terms = readTerms_();
  const invoices = readInvoices_();
  const customers = readCustomers_();
  return {
    leases: leaseContracts_(), terms: terms, invoices: invoices, due: leaseDue_(terms, invoices),
    customers: Object.keys(customers).map(k => customers[k]), exemptions: readExemptions_(),
    options: { frequencies: Object.keys(BILL_FREQUENCIES), terms: Object.keys(PAYMENT_TERMS), statuses: INVOICE_STATUSES, exemptStatuses: EXEMPT_STATUSES }
  };
}

function financeForSchool_(schoolName) {
  const k = normalize_(schoolName);
  const ex = readExemptions_().filter(e => normalize_(e.school) === k)[0] || null;
  const invoices = readInvoices_().filter(i => normalize_(i.school) === k).slice(0, 8);
  const terms = readTerms_().filter(t => normalize_(t.school) === k);
  return { exemption: ex, invoices: invoices, terms: terms };
}

function apiSaveBillingTerms_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can set billing terms.');
  const lease = leaseContracts_().filter(l => l.key === payload.contractKey)[0];
  if (!lease) throw userError_('That lease contract was not found. Reload and try again.');
  const amount = money_(payload.amount);
  if (!(amount > 0)) throw userError_('Enter the amount billed each period.');
  const freq = BILL_FREQUENCIES.hasOwnProperty(payload.frequency) ? payload.frequency : 'Annual';
  const first = parseYmd_(payload.firstBill);
  if (!first) throw userError_('Pick the first bill date.');
  const termsName = PAYMENT_TERMS.hasOwnProperty(payload.terms) ? payload.terms : 'Net 30';
  const row = [lease.key, lease.school, lease.start, lease.end, amount, freq, payload.firstBill, termsName,
    cleanText_(payload.item, 80) || 'Lease payment', cleanText_(payload.po, 60), cleanText_(payload.memo, 300), new Date(), user.email];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = finRows_('Billing Terms', 14);
    const i = t.rows.findIndex(r => String(r[1]) === lease.key);
    if (i === -1) t.sheet.appendRow([Utilities.getUuid()].concat(row));
    else t.sheet.getRange(i + 2, 2, 1, row.length).setValues([row]);
  } finally {
    lock.releaseLock();
  }
  logActivity_(lease.school, 'FI', 'Lease billing set: ' + freq.toLowerCase() + ', $' + amount.toFixed(2), user.name);
  return apiFinance_(user);
}

function apiSaveCustomer_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can edit billing details.');
  const school = cleanText_(payload.school, 200);
  if (!school) throw userError_('Pick a school.');
  const email = cleanText_(payload.billToEmail, 200);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw userError_('Please enter a valid email address.');
  const row = [school, cleanText_(payload.qbName, 120), cleanText_(payload.billToName, 120), email,
    PAYMENT_TERMS.hasOwnProperty(payload.terms) ? payload.terms : '', new Date()];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = finRows_('Billing Customers', 6);
    const i = t.rows.findIndex(r => normalize_(r[0]) === normalize_(school));
    if (i === -1) t.sheet.appendRow(row); else t.sheet.getRange(i + 2, 1, 1, row.length).setValues([row]);
  } finally {
    lock.releaseLock();
  }
  return apiFinance_(user);
}

function nextInvoiceRef_(rows) {
  let max = 0;
  rows.forEach(r => { const m = String(r[1]).match(/^PG-(\d+)$/); if (m) max = Math.max(max, Number(m[1])); });
  return 'PG-' + String(max + 1).padStart(4, '0');
}

function cleanLines_(lines) {
  return (Array.isArray(lines) ? lines : []).slice(0, 40).map(l => ({
    item: cleanText_(l.item, 80), description: cleanText_(l.description, 300),
    qty: Math.max(0, Number(l.qty) || 0), rate: money_(l.rate)
  })).filter(l => (l.item || l.description) && l.qty > 0);
}

function invoiceRow_(inv) {
  return [inv.ref, inv.school, inv.customer, inv.type, inv.po, inv.date, inv.due, inv.terms, JSON.stringify(inv.lines), inv.subtotal,
    inv.taxable ? 'Y' : 'N', inv.taxRate, inv.tax, inv.total, inv.status, inv.qbNumber, inv.sentAt, inv.paidAt, inv.memo, inv.period, inv.termsId];
}

function totals_(inv) {
  inv.subtotal = Math.round(inv.lines.reduce((a, l) => a + l.qty * l.rate, 0) * 100) / 100;
  inv.tax = inv.taxable ? Math.round(inv.subtotal * inv.taxRate) / 100 : 0;
  inv.total = Math.round((inv.subtotal + inv.tax) * 100) / 100;
  return inv;
}

function apiSaveInvoice_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can edit invoices.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let inv;
  try {
    const t = finRows_('Invoices', 25);
    const id = cleanText_(payload.id, 64);
    const i = id ? t.rows.findIndex(r => String(r[0]) === id) : -1;
    if (id && i === -1) throw userError_('That invoice was not found. Reload and try again.');
    const prev = i === -1 ? null : readInvoices_().filter(x => x.id === id)[0];
    const status = INVOICE_STATUSES.indexOf(payload.status) !== -1 ? payload.status : (prev ? prev.status : 'Draft');
    inv = {
      ref: prev ? prev.ref : nextInvoiceRef_(t.rows),
      school: cleanText_(payload.school, 200), customer: cleanText_(payload.customer, 120) || cleanText_(payload.school, 200),
      type: ['Lease payment', 'Service'].indexOf(payload.type) !== -1 ? payload.type : 'Product sale', po: cleanText_(payload.po, 60),
      date: parseYmd_(payload.date) ? payload.date : ymd_(new Date()), terms: PAYMENT_TERMS.hasOwnProperty(payload.terms) ? payload.terms : 'Net 30',
      lines: cleanLines_(payload.lines), taxable: !!payload.taxable, taxRate: Math.max(0, Math.min(30, Number(payload.taxRate) || 0)),
      status: status, qbNumber: cleanText_(payload.qbNumber, 40), memo: cleanText_(payload.memo, 500),
      period: prev ? prev.period : cleanText_(payload.period, 60), termsId: prev ? prev.termsId : cleanText_(payload.termsId, 64),
      sentAt: prev ? prev.sentAt : '', paidAt: prev ? prev.paidAt : ''
    };
    if (!inv.school) throw userError_('Pick the school or customer.');
    if (!inv.lines.length) throw userError_('Add at least one line with a quantity.');
    inv.due = parseYmd_(payload.due) ? payload.due : ymd_(new Date(parseYmd_(inv.date).getTime() + PAYMENT_TERMS[inv.terms] * 86400000));
    if (status === 'In QuickBooks' && !inv.sentAt) inv.sentAt = ymd_(new Date());
    if (status === 'Paid') { if (!inv.paidAt) inv.paidAt = ymd_(new Date()); if (!inv.sentAt) inv.sentAt = inv.paidAt; }
    if (status !== 'Paid') inv.paidAt = '';
    totals_(inv);
    const now = new Date();
    if (i === -1) t.sheet.appendRow([Utilities.getUuid()].concat(invoiceRow_(inv)).concat([now, user.email, now]));
    else { t.sheet.getRange(i + 2, 2, 1, 21).setValues([invoiceRow_(inv)]); t.sheet.getRange(i + 2, 25).setValue(now); }
    t.sheet.getRange(2, 7, t.sheet.getLastRow() - 1, 2).setNumberFormat('yyyy-mm-dd');
    if (!prev || prev.status !== inv.status) logActivity_(inv.school, 'FI', 'Invoice ' + inv.ref + ' ' + (prev ? 'marked ' + inv.status : 'created') + ' ($' + inv.total.toFixed(2) + ')', user.name);
  } finally {
    lock.releaseLock();
  }
  return apiFinance_(user);
}

function apiPrepareLeaseInvoice_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can prepare invoices.');
  const fin = apiFinance_(user);
  const due = fin.due.filter(d => d.termsId === payload.termsId && d.period === payload.period)[0];
  if (!due) throw userError_('That lease invoice was already prepared, or is not due yet.');
  const t = fin.terms.filter(x => x.id === due.termsId)[0];
  const cust = fin.customers.filter(c => normalize_(c.school) === normalize_(t.school))[0] || {};
  const ex = fin.exemptions.filter(e => normalize_(e.school) === normalize_(t.school))[0];
  return apiSaveInvoice_(user, {
    school: t.school, customer: cust.qbName || t.school, type: 'Lease payment', po: t.po, date: due.billDate, terms: cust.terms || t.terms,
    lines: [{ item: t.item || 'Lease payment', description: t.school + ' lease, ' + due.period, qty: 1, rate: t.amount }],
    taxable: !!(ex && ex.status === 'Not exempt'), taxRate: 0, status: 'Draft', memo: t.memo, period: due.period, termsId: t.id
  });
}

function apiSaveExemption_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can edit tax exemptions.');
  const school = cleanText_(payload.school, 200);
  if (!school) throw userError_('Pick a school.');
  const link = cleanText_(payload.link, 1500);
  if (link && !/^https:\/\//i.test(link)) throw userError_('The certificate link must start with https://');
  const row = [school, cleanText_(payload.state, 40), EXEMPT_STATUSES.indexOf(payload.status) !== -1 ? payload.status : 'Requested', link,
    cleanText_(payload.number, 60), parseYmd_(payload.expires) ? payload.expires : '', cleanText_(payload.notes, 500), new Date(), user.email];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = finRows_('Tax Exemptions', 10);
    const id = cleanText_(payload.id, 64);
    const i = id ? t.rows.findIndex(r => String(r[0]) === id) : t.rows.findIndex(r => normalize_(r[1]) === normalize_(school));
    if (i === -1) t.sheet.appendRow([Utilities.getUuid()].concat(row)); else t.sheet.getRange(i + 2, 2, 1, row.length).setValues([row]);
  } finally {
    lock.releaseLock();
  }
  logActivity_(school, 'FI', 'Tax exemption: ' + row[2], user.name);
  return apiFinance_(user);
}

/* ------------------------------------------------------------------ */
/* Inventory: products, the shipments log and stock by location        */
/* ------------------------------------------------------------------ */

// Every stock number is calculated from the Shipments tab. A location is
// "wh:<storage id>" (a warehouse or storage spot), "school:<name>" (units
// placed at a school that College Products still owns), "sold:<name>" (sold
// to that school), "supplier" or "scrap". A Count sets a location's number.
const SHIPMENT_TYPES = ['Shipment', 'Pickup', 'Transfer', 'Received', 'Sale', 'Count', 'Write-off'];
const PRODUCT_CATEGORIES = ['Combo', 'Fridge', 'Microwave', 'Loft', 'Bed', 'Safe', 'Parts', 'Other'];
const PRODUCT_SEED = [
  ['p-27c', '2.7 Combo', 'Combo', '2.7 cb, 2.7 base combo, 2.7 combo'],
  ['p-32c', '3.2 Combo', 'Combo', '3.2 cb, 3.2 combo, 3.2 base combo, 3.2 new base combo, microchill 3.2 combo, 3.2combo'],
  ['p-45c', '4.5 Combo', 'Combo', '4.5 combo, 4.5combo'],
  ['p-73c', '7.3 Combo (Avanti)', 'Combo', '7.3 avanti, 7.3 combo'],
  ['p-combo', 'Combo (size not noted)', 'Combo', 'combo, combos, rental combo, c'],
  ['p-26f', '2.7 Fridge', 'Fridge', '2.6 fridge, microchill 2.6 fridge only, 2.7 fridge, microchill 2.7 fridge only'],
  ['p-32f', '3.2 Fridge', 'Fridge', '3.2 fridge, 3.2 fridges, microchill 3.2 fridge/freezer only, fridge rental'],
  ['p-mw', 'Microwave', 'Microwave', 'mw, base mw, usb mw, microwave'],
  ['p-loft', 'Loft bed', 'Loft', 'loft, loft kit, loft beds, jr loft'],
  ['p-bed', 'Bed frame', 'Bed', 'bed, beds, bed frames, carrick beds'],
  ['p-safe', 'Safe', 'Safe', 'safe, safes'],
  ['p-unit', 'Unit (product not noted)', 'Other', '']
];

function readProducts_() {
  return finRows_('Products', 6).rows.filter(r => r[0]).map(r => ({
    id: String(r[0]), name: String(r[1] || ''), category: String(r[2] || 'Other'),
    aliases: String(r[3] || '').split(',').map(a => a.trim()).filter(Boolean), active: String(r[4]) !== 'N', notes: String(r[5] || '')
  }));
}

function seedProducts_() {
  const t = finRows_('Products', 6);
  const have = {}; t.rows.forEach(r => { have[String(r[0])] = true; });
  const add = PRODUCT_SEED.filter(p => !have[p[0]]).map(p => [p[0], p[1], p[2], p[3], 'Y', '']);
  if (add.length) t.sheet.getRange(t.sheet.getLastRow() + 1, 1, add.length, 6).setValues(add);
  return add.length;
}

function readShipments_() {
  return finRows_('Shipments', 12).rows.concat(finRows_('Rental Moves', 12).rows).filter(r => r[0]).map(r => ({
    id: String(r[0]), date: dateOnly_(r[1]), type: String(r[2] || ''), product: String(r[3] || ''), qty: Number(r[4]) || 0,
    from: String(r[5] || ''), to: String(r[6] || ''), ref: String(r[7] || ''), notes: String(r[8] || ''), source: String(r[9] || ''),
    createdAt: iso_(r[10]), by: String(r[11] || '')
  }));
}

/** Location label and kind for display. */
function locInfo_(loc, storageById) {
  const i = loc.indexOf(':');
  const kind = i === -1 ? loc : loc.slice(0, i), ref = i === -1 ? '' : loc.slice(i + 1);
  if (kind === 'wh') {
    const st = storageById[ref];
    return { kind: 'warehouse', label: st ? (st.company || st.address || 'Storage') + (st.school ? ' (' + st.school + ')' : '') : 'Removed storage location', school: st ? st.school : '' };
  }
  if (kind === 'school') return { kind: 'school', label: ref, school: ref };
  if (kind === 'rentals') return { kind: 'pool', label: 'Rental stock (no storage set for the school)' };
  if (kind === 'sold') return { kind: 'sold', label: ref + ' (sold)', school: ref };
  if (kind === 'supplier') return { kind: 'supplier', label: 'Supplier' };
  if (kind === 'scrap') return { kind: 'scrap', label: 'Written off' };
  return { kind: 'other', label: loc };
}

/** Stock by location and product, plus the last movement at each location. */
function computeStock_(shipments) {
  const stock = {}, last = {};
  const tracked = loc => /^(wh|school|sold):/.test(loc);
  const bump = (loc, p, q) => { if (!tracked(loc)) return; stock[loc] = stock[loc] || {}; stock[loc][p] = (stock[loc][p] || 0) + q; };
  shipments.slice().sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)).forEach(s => {
    if (s.type === 'Count') { if (tracked(s.to)) { stock[s.to] = stock[s.to] || {}; stock[s.to][s.product] = s.qty; } }
    else { bump(s.from, s.product, -s.qty); bump(s.to, s.product, s.qty); }
    [s.from, s.to].forEach(loc => { if (tracked(loc) && (!last[loc] || s.date >= last[loc].date)) last[loc] = { date: s.date, type: s.type, qty: s.qty, product: s.product }; });
  });
  return { stock: stock, last: last };
}

function inventoryState_() {
  const products = readProducts_();
  const shipments = readShipments_();
  const storage = readGeo_().storage;
  const storageById = {}; storage.forEach(st => { storageById[st.id] = st; });
  const calc = computeStock_(shipments);
  const locs = {};
  storage.filter(st => st.status === 'Active').forEach(st => { locs['wh:' + st.id] = true; });
  Object.keys(calc.stock).forEach(l => { locs[l] = true; });
  const program = {};
  readGeo_().locations.forEach(l => { if (l.program) program[schoolKey_(l.school)] = l.program; });
  const locations = Object.keys(locs).map(loc => {
    const info = locInfo_(loc, storageById);
    if (info.school) info.program = program[schoolKey_(info.school)] || '';
    const items = calc.stock[loc] || {};
    Object.keys(items).forEach(p => { if (!items[p]) delete items[p]; });
    return Object.assign({ loc: loc, items: items, total: Object.keys(items).reduce((a, p) => a + items[p], 0), last: calc.last[loc] || null,
      storageId: loc.indexOf('wh:') === 0 ? loc.slice(3) : '', type: loc.indexOf('wh:') === 0 && storageById[loc.slice(3)] ? storageById[loc.slice(3)].type : '' }, info);
  }).sort((a, b) => ({ warehouse: 0, school: 1, sold: 2 }[a.kind] - { warehouse: 0, school: 1, sold: 2 }[b.kind]) || a.label.localeCompare(b.label));
  return { products: products, shipments: shipments, locations: locations, storageById: storageById };
}

function apiInventory_(user) {
  if (!can_(user, 'inventory')) throw userError_('Your role cannot open Inventory.');
  const inv = inventoryState_();
  const b2c = getSnapshot_().schools.filter(s => s.products && s.products.length).map(s => ({
    school: s.name, ordered: s.ordered, inStock: s.inStock, status: s.stockStatus, products: s.products
  }));
  return {
    products: inv.products, locations: inv.locations,
    shipments: inv.shipments.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 400).map(s => Object.assign(s, {
      fromLabel: locInfo_(s.from, inv.storageById).label, toLabel: locInfo_(s.to, inv.storageById).label
    })),
    shipmentCount: inv.shipments.length, b2c: b2c,
    schools: getSnapshot_().schools.map(s => s.name).sort(),
    options: { types: SHIPMENT_TYPES, categories: PRODUCT_CATEGORIES }, canEdit: can_(user, 'inventory.edit')
  };
}

/** Small per-location summary for the map and school pages: units and the last movement. */
function inventorySummary_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('inv_v1');
  if (hit) return JSON.parse(hit);
  const inv = inventoryState_();
  const out = {};
  inv.locations.forEach(l => {
    const key = l.kind === 'warehouse' ? 'wh:' + l.storageId : l.kind + ':' + schoolKey_(l.school);
    const prev = out[key] || { units: 0, last: null };
    prev.units += l.total;
    if (l.last && (!prev.last || l.last.date > prev.last.date)) prev.last = l.last;
    out[key] = prev;
  });
  const json = JSON.stringify(out);
  if (json.length < 95000) cache.put('inv_v1', json, 600);
  return out;
}

function inventoryForSchool_(name) {
  const inv = inventoryState_();
  const key = schoolKey_(name);
  const mine = loc => { const i = loc.indexOf(':'); return i !== -1 && /^(school|sold)$/.test(loc.slice(0, i)) && schoolKey_(loc.slice(i + 1)) === key; };
  const pname = {}; inv.products.forEach(p => { pname[p.id] = p.name; });
  const sum = kind => {
    const o = {};
    inv.locations.filter(l => l.kind === kind && schoolKey_(l.school) === key).forEach(l => Object.keys(l.items).forEach(p => { o[pname[p] || p] = (o[pname[p] || p] || 0) + l.items[p]; }));
    return Object.keys(o).map(k => ({ product: k, qty: o[k] }));
  };
  const moves = inv.shipments.filter(s => mine(s.from) || mine(s.to)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map(s => ({
    date: s.date, type: s.type, product: pname[s.product] || s.product, qty: s.qty, from: locInfo_(s.from, inv.storageById).label, to: locInfo_(s.to, inv.storageById).label, ref: s.ref
  }));
  return { placed: sum('school'), sold: sum('sold'), moves: moves };
}

function cleanLoc_(v) {
  const s = cleanText_(v, 240);
  if (/^(supplier|scrap)$/.test(s)) return s;
  const m = s.match(/^(wh|school|sold):(.+)$/);
  return m ? m[1] + ':' + m[2].trim() : '';
}

function apiSaveShipment_(user, payload) {
  if (!can_(user, 'inventory.edit')) throw userError_('Your role cannot log shipments.');
  const id = cleanText_(payload.id, 64);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = finRows_('Shipments', 12);
    const i = id ? t.rows.findIndex(r => String(r[0]) === id) : -1;
    if (id && i === -1) throw userError_('That shipment was not found. Reload and try again.');
    if (payload.remove) {
      if (i !== -1) t.sheet.deleteRow(i + 2);
    } else {
      const type = SHIPMENT_TYPES.indexOf(payload.type) !== -1 ? payload.type : 'Shipment';
      const products = readProducts_();
      const product = products.filter(p => p.id === payload.product)[0];
      if (!product) throw userError_('Pick a product.');
      const qty = Math.round(Number(payload.qty));
      if (!isFinite(qty) || qty < 0 || (qty === 0 && type !== 'Count')) throw userError_('Enter a quantity.');
      const date = parseYmd_(payload.date) ? payload.date : ymd_(new Date());
      const from = type === 'Count' ? '' : cleanLoc_(payload.from), to = cleanLoc_(payload.to);
      if (!to) throw userError_(type === 'Count' ? 'Pick where you counted.' : 'Pick where the units went.');
      if (type !== 'Count' && !from) throw userError_('Pick where the units came from.');
      if (from && from === to) throw userError_('From and To are the same place.');
      const row = [date, type, product.id, qty, from, to, cleanText_(payload.ref, 80), cleanText_(payload.notes, 400), i === -1 ? 'Pangia' : String(t.rows[i][9] || 'Pangia'), new Date(), user.name];
      if (i === -1) t.sheet.appendRow([Utilities.getUuid()].concat(row)); else t.sheet.getRange(i + 2, 2, 1, row.length).setValues([row]);
      const sch = [to, from].map(l => (l.match(/^(?:school|sold):(.+)$/) || [])[1]).filter(Boolean)[0] || '';
      logActivity_(sch, 'IN', type + ': ' + qty + ' ' + product.name + (sch ? '' : ' (' + (locInfo_(to, {}).label || '') + ')'), user.name);
    }
  } finally {
    lock.releaseLock();
  }
  CacheService.getScriptCache().remove('inv_v1');
  return apiInventory_(user);
}

function apiSaveProduct_(user, payload) {
  if (!can_(user, 'inventory.edit')) throw userError_('Your role cannot edit products.');
  const name = cleanText_(payload.name, 80);
  if (name.length < 2) throw userError_('Enter a product name.');
  const row = [name, PRODUCT_CATEGORIES.indexOf(payload.category) !== -1 ? payload.category : 'Other', cleanText_(payload.aliases, 400), payload.active === false ? 'N' : 'Y', cleanText_(payload.notes, 300)];
  const t = finRows_('Products', 6);
  const id = cleanText_(payload.id, 64);
  const i = id ? t.rows.findIndex(r => String(r[0]) === id) : -1;
  if (i === -1) {
    if (readProducts_().some(p => normalize_(p.name) === normalize_(name))) throw userError_('A product with that name already exists.');
    t.sheet.appendRow([Utilities.getUuid().slice(0, 8)].concat(row));
  } else t.sheet.getRange(i + 2, 2, 1, row.length).setValues([row]);
  return apiInventory_(user);
}

/** Finds a product from free text like "232 C", "3.2 CB" or "160 combo". */
function matchProduct_(text, products) {
  const s = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9.\/ ]/g, ' ').replace(/\s+/g, ' ') + ' ';
  let best = null, bestLen = 0;
  products.forEach(p => [p.name].concat(p.aliases).forEach(a => {
    const al = String(a).toLowerCase().trim();
    if (al && s.indexOf(' ' + al + ' ') !== -1 && al.length > bestLen) { best = p; bestLen = al.length; }
  }));
  return best;
}

/* ------------------------------------------------------------------ */
/* WooCommerce sales sync (for sales tax and the year-end summary)     */
/* ------------------------------------------------------------------ */

function wooGet_(path, params) {
  const p = PropertiesService.getScriptProperties();
  const site = String(p.getProperty('SITE_URL') || '').replace(/\/+$/, '');
  const key = p.getProperty('CONSUMER_KEY'), secret = p.getProperty('CONSUMER_SECRET');
  if (!site || !key || !secret) throw userError_('WooCommerce is not connected. Add SITE_URL, CONSUMER_KEY and CONSUMER_SECRET in Script Properties.');
  const q = Object.keys(params || {}).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
  const res = UrlFetchApp.fetch(site + '/wp-json/wc/v3/' + path + (q ? '?' + q : ''), {
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(key + ':' + secret), 'User-Agent': 'Pangia/1.0' }, muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 300) throw new Error('WooCommerce ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
  return { body: JSON.parse(res.getContentText()), pages: Number(res.getHeaders()['X-WP-TotalPages'] || res.getHeaders()['x-wp-totalpages'] || 1) };
}

/** University ID to school, state and rate, from the School Tax tab (seeded from the WooCommerce Universities export). */
/** A forgiving match key for school names: ignores case, punctuation, HTML entities, "&", "and", "at", "the" and "Saint"/"St". */
function schoolKey_(name) {
  return String(name || '').replace(/&amp;/gi, '&').replace(/&#0?39;|&rsquo;/gi, "'").toLowerCase()
    .replace(/univesity/g, 'university').replace(/\bsaint\b/g, 'st').replace(/&/g, ' ')
    .replace(/\b(and|at|the)\b/g, ' ').replace(/[^a-z0-9]/g, '');
}

function readSchoolTax_() {
  const byId = {}, byName = {};
  finRows_('School Tax', 5).rows.filter(r => r[0] !== '' || r[1]).forEach(r => {
    const s = { id: String(r[0]).trim(), school: String(r[1] || '').trim(), state: String(r[2] || '').trim().toUpperCase(), rate: Number(r[3]) || 0 };
    if (s.id) byId[s.id] = s;
    if (s.school) byName[schoolKey_(s.school)] = s;
  });
  Object.keys(SCHOOL_ALIASES).forEach(k => { if (!byName[k] && byId[SCHOOL_ALIASES[k]]) byName[k] = byId[SCHOOL_ALIASES[k]]; });
  return { byId: byId, byName: byName };
}

function seedSchoolTax_() {
  const t = finRows_('School Tax', 5);
  const have = {}; t.rows.forEach(r => { have[String(r[0])] = true; });
  const add = SCHOOL_TAX_SEED.filter(s => !have[String(s[0])]).map(s => [String(s[0]), s[1], s[2], String(s[3]), '']);
  if (add.length) t.sheet.getRange(t.sheet.getLastRow() + 1, 1, add.length, 5).setValues(add);
  return add.length;
}

/** Run after editing the School Tax tab or updating this code: adds any missing schools and refreshes the numbers. */
function updateSchoolTax() {
  Logger.log('School Tax: ' + seedSchoolTax_() + ' schools added.');
  CacheService.getScriptCache().remove('sales_v1');
  const st = readSchoolTax_();
  const left = finRows_('Sales Orders', 22).rows.filter(r => r[0] && !(st.byId[String(r[19])] || st.byName[schoolKey_(r[7])]));
  const names = {}; left.forEach(r => { const n = String(r[7] || '(blank)'); names[n] = (names[n] || 0) + 1; });
  Logger.log(left.length + ' orders still without a school: ' + Object.keys(names).sort((a, b) => names[b] - names[a]).slice(0, 15).map(n => n + ' (' + names[n] + ')').join(', '));
}

const isTaxFee_ = f => /\btax\b/i.test(String(f.name || '')) && !/processing/i.test(String(f.name || ''));
const isProcessingFee_ = f => /processing fee/i.test(String(f.name || ''));

function billingSchool_(o) {
  const m = (o.meta_data || []).filter(x => /^_?billing_school_name$/i.test(String(x.key)))[0];
  return m ? String(m.value || '').trim() : '';
}

/** The school on an order: the University ID on its items, then the billing school name. */
function orderUniversity_(o, schoolTax) {
  for (const li of (o.line_items || [])) {
    const m = (li.meta_data || []).filter(x => /^_?university[ _]?id$/i.test(String(x.key)))[0];
    if (m && String(m.value).trim()) return String(m.value).trim();
  }
  const s = schoolTax.byName[schoolKey_(billingSchool_(o))];
  return s ? s.id : '';
}

/** Rental term from the line item's "Rental" option: Fall, Spring, Academic year, Summer, or blank. */
function rentalTerm_(li) {
  const m = (li.meta_data || []).filter(x => /^rental$/i.test(String(x.key)) || /term|rental period/i.test(String(x.key)))[0];
  const v = String((m && (m.display_value || m.value)) || '').replace(/<[^>]*>/g, ' ').toLowerCase();
  if (/purchase/.test(v)) return 'Purchase';
  if (/fall/.test(v)) return 'Fall';
  if (/spring/.test(v)) return 'Spring';
  if (/summer/.test(v)) return 'Summer';
  if (/academic|full year|school year|year/.test(v)) return 'Academic year';
  return '';
}

function orderToRows_(o, schoolTax) {
  const day = String(o.date_paid || o.date_created || '').slice(0, 10);
  const bill = o.billing || {};
  const uni = orderUniversity_(o, schoolTax);
  const school = (schoolTax.byId[uni] && schoolTax.byId[uni].school) || billingSchool_(o).replace(/&amp;/gi, '&');
  const fees = o.fee_lines || [];
  const tax = fees.filter(isTaxFee_).reduce((a, f) => a + (Number(f.total) || 0), 0) + (Number(o.total_tax) || 0);
  const processing = fees.filter(isProcessingFee_).reduce((a, f) => a + (Number(f.total) || 0), 0);
  const otherFees = fees.filter(f => !isTaxFee_(f) && !isProcessingFee_(f));
  const rateFee = fees.filter(isTaxFee_).map(f => (String(f.name).match(/([\d.]+)\s*%/) || [])[1]).filter(Boolean)[0];
  const itemsNet = (o.line_items || []).reduce((a, li) => a + (Number(li.total) || 0), 0);
  const other = otherFees.reduce((a, f) => a + (Number(f.total) || 0), 0);
  const shipping = Number(o.shipping_total) || 0;
  const taxable = tax > 0 ? itemsNet + other : 0;
  const share = v => (taxable > 0 ? Math.round(tax * v / taxable * 100) / 100 : 0);
  const lines = (o.line_items || []).map(li => {
    const net = Number(li.total) || 0;
    return [String(o.id), day, school, '', String(li.name || '').slice(0, 120), Number(li.quantity) || 0, net, share(net), rentalTerm_(li)];
  }).concat(otherFees.map(f => {
    const v = Number(f.total) || 0;
    return [String(o.id), day, school, '', /^transfer/i.test(String(f.name)) ? 'Transfer fee' : String(f.name || 'Fee').slice(0, 120), 1, v, share(v), ''];
  })).concat(processing ? [[String(o.id), day, school, '', 'Processing fee', 1, processing, 0, '']] : []);
  const total = Number(o.total) || 0;
  const refunded = (o.refunds || []).reduce((a, r) => a + Math.abs(Number(r.total) || 0), 0);
  const refundTax = total > 0 ? Math.round(refunded * tax / total * 100) / 100 : 0;
  const order = [String(o.id), String(o.number || o.id), day, String(o.status || ''), '', String(bill.city || ''), String(bill.postcode || ''),
    school, itemsNet, taxable, shipping, other, Number(o.discount_total) || 0, Math.round(tax * 100) / 100, total, refunded, refundTax, String(o.date_modified || ''),
    String(bill.email || '').toLowerCase(), uni, processing, rateFee ? Number(rateFee) : ''];
  return { order: order, lines: lines };
}

/**
 * Pulls new and changed WooCommerce orders into the Sales Orders and Sales
 * Lines tabs. Picks up where it left off, so it is safe to run any time.
 * The first run starts from SALES_SYNC_FROM (default Jan 1 last year).
 */
function syncSales() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { Logger.log('A sales sync is already running. It continues on its own.'); return { done: false, fetched: 0, total: 0, message: 'A sync is already running in the background.' }; }
  try { return syncSalesRun_(); } finally { lock.releaseLock(); }
}

const SALES_FIELDS = 'id,number,status,date_paid,date_created,date_modified,billing,meta_data,line_items,fee_lines,shipping_total,discount_total,total_tax,total,refunds';

function salesTrigger_(minutes) {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'syncSales') ScriptApp.deleteTrigger(t); });
  const b = ScriptApp.newTrigger('syncSales').timeBased();
  (minutes < 60 ? b.everyMinutes(minutes) : b.everyHours(1)).create();
}

function syncSalesRun_() {
  const props = PropertiesService.getScriptProperties();
  const started = Date.now();
  const fromDay = String(props.getProperty('SALES_SYNC_FROM') || (new Date().getFullYear() - 1) + '-01-01').slice(0, 10);
  const since = props.getProperty('SALES_SYNCED_TO') || (fromDay + 'T00:00:00');
  let page = Number(props.getProperty('SALES_SYNC_PAGE') || 1);
  const runStart = props.getProperty('SALES_SYNC_RUN_START') || new Date().toISOString().slice(0, 19);
  props.setProperty('SALES_SYNC_RUN_START', runStart);

  const schoolTax = readSchoolTax_();
  const os = finRows_('Sales Orders', 22), ls = finRows_('Sales Lines', 9);
  // Orders placed before the start date are left out, even if they were edited later.
  const orders = {}; os.rows.forEach(r => { if (r[0] && String(dateOnly_(r[2])) >= fromDay) orders[String(r[0])] = r; });
  const lines = {}; ls.rows.forEach(r => { if (r[0] && orders[String(r[0])]) (lines[String(r[0])] = lines[String(r[0])] || []).push(r); });
  let fetched = 0, done = false;
  // Stop reading at 2.5 minutes so there is time left to write the tabs before the 6-minute limit
  // (writing takes longer as the tabs grow).
  while (Date.now() - started < 150000) {
    // Ordered by id so pages don't shift when an order is edited between runs.
    const res = wooGet_('orders', { per_page: 100, _fields: SALES_FIELDS, page: page, after: fromDay + 'T00:00:00', modified_after: since, orderby: 'id', order: 'asc', status: 'any', dates_are_gmt: 'true' });
    res.body.forEach(o => {
      const id = String(o.id);
      const placed = String(o.date_paid || o.date_created || '').slice(0, 10);
      if (NON_SALE_STATUSES.indexOf(String(o.status)) !== -1 || placed < fromDay) { delete orders[id]; delete lines[id]; return; }
      const rows = orderToRows_(o, schoolTax);
      orders[id] = rows.order; lines[id] = rows.lines; fetched++;
    });
    if (page >= res.pages || res.body.length === 0) { done = true; break; }
    page++;
  }
  const orderRows = Object.keys(orders).map(k => orders[k]).sort((a, b) => String(a[2]).localeCompare(String(b[2])));
  // Extensions and transfers carry no school: use the same customer's latest order that has one.
  const byEmail = {};
  orderRows.forEach(r => { if (r[19] && r[18]) byEmail[r[18]] = { uni: String(r[19]), school: r[7] }; });
  orderRows.forEach(r => {
    if (r[19] || !r[18] || !byEmail[r[18]]) return;
    r[19] = byEmail[r[18]].uni; r[7] = byEmail[r[18]].school;
    (lines[String(r[0])] || []).forEach(l => { l[2] = r[7]; });
  });
  const write = (sheet, rows, width) => {
    if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(width, sheet.getLastColumn())).clearContent();
    if (rows.length) sheet.getRange(2, 1, rows.length, width).setValues(rows);
  };
  write(os.sheet, orderRows, 22);
  write(ls.sheet, [].concat.apply([], Object.keys(lines).map(k => lines[k]).map(rows => rows.map(r => r.length < 9 ? r.concat(['']) : r))), 9);
  if (done) {
    props.setProperty('SALES_SYNCED_TO', runStart);
    props.deleteProperty('SALES_SYNC_PAGE'); props.deleteProperty('SALES_SYNC_RUN_START');
    props.setProperty('SALES_SYNC_AT', new Date().toISOString());
    if (props.getProperty('SALES_BACKFILL')) { props.deleteProperty('SALES_BACKFILL'); salesTrigger_(60); }
  } else {
    // page is already the next page to read (it was moved on after the last one was read).
    props.setProperty('SALES_SYNC_PAGE', String(page));
  }
  CacheService.getScriptCache().remove('sales_v1');
  // The daily stats and rental moves only need building once the read has caught up.
  if (done) {
    try { recordWebDaily_(orderRows); } catch (e) { console.warn('Web daily stats failed: ' + e); }
    try { buildRentalMoves_(orderRows, lines); } catch (e) { console.warn('Rental moves failed: ' + e); }
  }
  CacheService.getScriptCache().removeAll(['season_v1_delivery', 'season_v1_fall', 'season_v1_spring', 'restock_v5']);
  const noSchool = orderRows.filter(r => !r[19]).length;
  const msg = 'Sales sync: ' + fetched + ' orders read, ' + orderRows.length + ' on file, ' + noSchool + ' without a school.' +
    (done ? ' Up to date.' : ' More to read; it continues on the next run.');
  Logger.log(msg);
  return { done: done, fetched: fetched, total: orderRows.length, message: msg };
}

/** Run once: adds the School Tax tab, syncs now, then every hour (keeps the first big backfill moving). */
function setupSalesSync() {
  // Every 10 minutes until the first full sync is done, then hourly.
  PropertiesService.getScriptProperties().setProperty('SALES_BACKFILL', '1');
  salesTrigger_(10);
  ['Tax States', 'Tax Filing Log'].forEach(n => ensureTab_(n, MASTER_TABS[n]));
  Logger.log('School Tax: ' + seedSchoolTax_() + ' schools added.');
  return syncSales();
}

/** Run once after the switch to school-based tax: clears synced orders and starts the sync over. */
function resetSalesSync() {
  const props = PropertiesService.getScriptProperties();
  ['SALES_SYNCED_TO', 'SALES_SYNC_PAGE', 'SALES_SYNC_RUN_START', 'SALES_SYNC_AT'].forEach(k => props.deleteProperty(k));
  ['Sales Orders', 'Sales Lines'].forEach(n => {
    const sh = ensureTab_(n, MASTER_TABS[n]);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
    sh.getRange(1, 1, 1, MASTER_TABS[n].length).setValues([MASTER_TABS[n]]);
  });
  return setupSalesSync();
}

function apiSyncSales_(user) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can sync sales.');
  return syncSales();
}

/* ------------------------------------------------------------------ */
/* Sales tax by state and the filing calendar                          */
/* ------------------------------------------------------------------ */

function readSales_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('sales_v1');
  if (hit) return JSON.parse(hit);
  const n = v => Number(v) || 0;
  const st = readSchoolTax_();
  const out = finRows_('Sales Orders', 22).rows.filter(r => r[0]).map(r => {
    const s = st.byId[String(r[19])] || st.byName[schoolKey_(r[7])];
    return {
      d: dateOnly_(r[2]), st: s ? s.state : '', sc: s ? s.school : String(r[7] || ''), rate: s ? s.rate : 0, net: n(r[8]), tx: n(r[9]), sh: n(r[10]), fe: n(r[11]) + n(r[20]),
      tax: n(r[13]), tot: n(r[14]), rf: n(r[15]), rft: n(r[16])
    };
  });
  const json = JSON.stringify(out);
  if (json.length < 95000) cache.put('sales_v1', json, 900);
  return out;
}

function periodOf_(ymd, kind) {
  const y = ymd.slice(0, 4), m = Number(ymd.slice(5, 7));
  if (kind === 'year') return y;
  if (kind === 'quarter') return y + '-Q' + Math.ceil(m / 3);
  return ymd.slice(0, 7);
}

function stateFromSchool_(name) {
  const tx = readSchoolTax_().byName[schoolKey_(name)];
  if (tx && tx.state) return tx.state;
  const loc = readGeo_().locations.filter(l => normalize_(l.school) === normalize_(name))[0];
  const ex = readExemptions_().filter(e => normalize_(e.school) === normalize_(name))[0];
  const raw = String((ex && ex.state) || (loc && loc.state) || '').trim();
  if (raw.length === 2) return raw.toUpperCase();
  const code = Object.keys(STATE_NAMES).filter(k => STATE_NAMES[k].toLowerCase() === raw.toLowerCase())[0];
  return code || '';
}

function readTaxStates_() {
  return finRows_('Tax States', 5).rows.filter(r => r[0]).map(r => ({
    state: String(r[0]).toUpperCase(), registered: String(r[1]) !== 'N', frequency: String(r[2] || 'Monthly'), dueDay: Number(r[3]) || 20, notes: String(r[4] || '')
  }));
}

function readFilings_() {
  return finRows_('Tax Filing Log', 8).rows.filter(r => r[0]).map(r => ({
    id: String(r[0]), state: String(r[1]), period: String(r[2]), filedOn: dateOnly_(r[3]), amount: money_(r[4]), confirmation: String(r[5] || ''), notes: String(r[6] || ''), by: String(r[7] || '')
  }));
}

/** Periods to file for a state: the last closed one and the current one, with due dates. */
function filingPeriods_(ts) {
  const kind = ts.frequency === 'Quarterly' ? 'quarter' : ts.frequency === 'Annual' ? 'year' : 'month';
  const now = new Date();
  const out = [];
  for (let back = 3; back >= 0; back--) {
    let start, end;
    if (kind === 'month') { start = new Date(now.getFullYear(), now.getMonth() - back, 1); end = new Date(start.getFullYear(), start.getMonth() + 1, 0); }
    else if (kind === 'quarter') { const q0 = Math.floor(now.getMonth() / 3) * 3; start = new Date(now.getFullYear(), q0 - back * 3, 1); end = new Date(start.getFullYear(), start.getMonth() + 3, 0); }
    else { start = new Date(now.getFullYear() - back, 0, 1); end = new Date(start.getFullYear(), 11, 31); }
    const lastDay = new Date(end.getFullYear(), end.getMonth() + 2, 0).getDate();
    const due = new Date(end.getFullYear(), end.getMonth() + 1, Math.min(ts.dueDay, lastDay));
    out.push({ period: periodOf_(ymd_(start), kind), start: ymd_(start), end: ymd_(end), due: ymd_(due), closed: end < now });
  }
  return out;
}

function apiSalesTax_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can open sales tax.');
  const kind = ['month', 'quarter', 'year'].indexOf(payload.kind) !== -1 ? payload.kind : 'quarter';
  const sales = readSales_();
  const periods = {};
  const add = (period, st, field, v) => {
    const p = periods[period] = periods[period] || {};
    const s = p[st] = p[st] || { state: st, orders: 0, gross: 0, taxable: 0, exempt: 0, tax: 0, refunds: 0, refundTax: 0, b2bTaxable: 0, b2bExempt: 0, b2bTax: 0, noTax: 0, noTaxGross: 0 };
    s[field] += v;
  };
  sales.forEach(o => {
    if (!o.d) return;
    const per = periodOf_(o.d, kind), st = o.st || '??';
    const gross = o.net + o.sh + o.fe;
    add(per, st, 'orders', 1); add(per, st, 'gross', gross); add(per, st, 'taxable', o.tx); add(per, st, 'exempt', Math.max(0, gross - o.tx));
    add(per, st, 'tax', o.tax); add(per, st, 'refunds', o.rf); add(per, st, 'refundTax', o.rft);
    // Orders at a taxed school with no tax on file: mostly orders imported from the old website.
    if (!o.tax && o.rate > 0 && o.net > 0) { add(per, st, 'noTax', 1); add(per, st, 'noTaxGross', gross); }
  });
  const stateCache = {};
  readInvoices_().filter(i => i.status === 'In QuickBooks' || i.status === 'Paid' || i.status === 'Ready').forEach(i => {
    const st = stateCache[i.school] !== undefined ? stateCache[i.school] : (stateCache[i.school] = stateFromSchool_(i.school) || '??');
    const per = periodOf_(i.date, kind);
    if (i.taxable) { add(per, st, 'b2bTaxable', i.subtotal); add(per, st, 'b2bTax', i.tax); } else add(per, st, 'b2bExempt', i.subtotal);
  });
  const round = o => { Object.keys(o).forEach(k => { if (typeof o[k] === 'number') o[k] = Math.round(o[k] * 100) / 100; }); return o; };
  const list = Object.keys(periods).sort().reverse().map(per => ({ period: per, states: Object.keys(periods[per]).sort((a, b) => (STATE_NAMES[a] || 'zz' + a).localeCompare(STATE_NAMES[b] || 'zz' + b)).map(k => round(periods[per][k])) }));
  const states = readTaxStates_();
  const filings = readFilings_();
  const calendar = states.filter(s => s.registered).map(s => ({
    state: s.state, name: STATE_NAMES[s.state] || s.state, frequency: s.frequency, dueDay: s.dueDay, notes: s.notes,
    periods: filingPeriods_(s).map(p => Object.assign(p, { filed: filings.filter(f => f.state === s.state && f.period === p.period)[0] || null }))
  }));
  const p = PropertiesService.getScriptProperties();
  return { kind: kind, periods: list, calendar: calendar, taxStates: states, stateNames: STATE_NAMES, syncedAt: p.getProperty('SALES_SYNC_AT') || '', ordersOnFile: sales.length };
}

function apiSaveTaxState_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can edit tax states.');
  const st = String(payload.state || '').trim().toUpperCase();
  if (!STATE_NAMES[st]) throw userError_('Pick a state.');
  const row = [st, payload.registered === false ? 'N' : 'Y', ['Monthly', 'Quarterly', 'Annual'].indexOf(payload.frequency) !== -1 ? payload.frequency : 'Monthly',
    Math.max(1, Math.min(31, Number(payload.dueDay) || 20)), cleanText_(payload.notes, 300)];
  const t = finRows_('Tax States', 5);
  const i = t.rows.findIndex(r => String(r[0]).toUpperCase() === st);
  if (payload.remove) { if (i !== -1) t.sheet.deleteRow(i + 2); }
  else if (i === -1) t.sheet.appendRow(row); else t.sheet.getRange(i + 2, 1, 1, 5).setValues([row]);
  return apiSalesTax_(user, { kind: payload.kind });
}

function apiLogFiling_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can log filings.');
  const st = String(payload.state || '').toUpperCase();
  if (!STATE_NAMES[st] || !payload.period) throw userError_('Pick the state and period.');
  const t = finRows_('Tax Filing Log', 8);
  const i = t.rows.findIndex(r => String(r[1]) === st && String(r[2]) === payload.period);
  if (payload.undo) { if (i !== -1) t.sheet.deleteRow(i + 2); }
  else {
    const row = [st, String(payload.period), parseYmd_(payload.filedOn) ? payload.filedOn : ymd_(new Date()), money_(payload.amount), cleanText_(payload.confirmation, 80), cleanText_(payload.notes, 300), user.name];
    if (i === -1) t.sheet.appendRow([Utilities.getUuid()].concat(row)); else t.sheet.getRange(i + 2, 2, 1, row.length).setValues([row]);
    logActivity_('', 'FI', STATE_NAMES[st] + ' sales tax filed for ' + payload.period, user.name);
  }
  return apiSalesTax_(user, { kind: payload.kind });
}

/* ------------------------------------------------------------------ */
/* Year-end summary                                                    */
/* ------------------------------------------------------------------ */

function productGroup_(name) {
  const n = String(name || '').toLowerCase();
  const size = (n.match(/(\d+\.\d)/) || [])[1];
  if (/processing fee/.test(n)) return 'Processing fees';
  if (/transfer/.test(n)) return 'Transfer fees';
  if (/termination|late fee|damage|replacement/.test(n)) return 'Termination and damage fees';
  if (/extension/.test(n)) return 'Rental extensions';
  if (/^upgrade|shelf|ladder|rail/.test(n)) return 'Loft add-ons';
  if (/safe/.test(n)) return /quickkey|purchase|buy/.test(n) ? 'QuickKey Safe (sale)' : 'Safe rental';
  if (/loft/.test(n)) return 'Loft kit';
  if (/combo|microchill|combination/.test(n)) return (size ? size + ' ' : '') + 'Combo';
  if (/fridge|refrigerator|freezer/.test(n)) return (size ? size + ' ' : '') + 'Fridge';
  if (/shelf|ladder|rail/.test(n)) return 'Loft add-ons';
  if (/assembl|clean|deliver|service/.test(n)) return 'Services';
  return 'Other';
}

function apiYearEnd_(user, payload) {
  if (!can_(user, 'finance')) throw userError_('Only Managers and Finance can open the year-end summary.');
  const year = String(Number(payload.year) || new Date().getFullYear());
  const byProduct = {}, bySchool = {}, byMonth = {};
  const bump = (map, key, fields) => { const r = map[key] = map[key] || { key: key, b2c: 0, lease: 0, purchase: 0, qty: 0, tax: 0 }; Object.keys(fields).forEach(f => { r[f] += fields[f]; }); };
  finRows_('Sales Lines', 8).rows.filter(r => r[0] && String(dateOnly_(r[1])).slice(0, 4) === year).forEach(r => {
    const net = Number(r[6]) || 0, tax = Number(r[7]) || 0, qty = Number(r[5]) || 0, d = dateOnly_(r[1]);
    bump(byProduct, productGroup_(r[4]), { b2c: net, qty: qty, tax: tax });
    bump(bySchool, String(r[2] || 'Unknown school'), { b2c: net, tax: tax });
    bump(byMonth, d.slice(0, 7), { b2c: net, tax: tax });
  });
  let refunds = 0;
  readSales_().forEach(o => { if (o.d.slice(0, 4) === year) refunds += o.rf; });
  readInvoices_().filter(i => (i.status === 'In QuickBooks' || i.status === 'Paid') && i.date.slice(0, 4) === year).forEach(i => {
    const f = i.type === 'Lease payment' ? 'lease' : 'purchase';
    i.lines.forEach(l => { const o = {}; o[f] = l.qty * l.rate; o.qty = i.type === 'Lease payment' ? 0 : l.qty; bump(byProduct, i.type === 'Lease payment' ? 'Lease payments' : productGroup_(l.item + ' ' + l.description), o); });
    const s = {}; s[f] = i.subtotal; s.tax = i.tax; bump(bySchool, i.school, s); bump(byMonth, i.date.slice(0, 7), s);
  });
  const round = m => Object.keys(m).map(k => m[k]).map(r => { ['b2c', 'lease', 'purchase', 'tax'].forEach(f => { r[f] = Math.round(r[f] * 100) / 100; }); r.total = Math.round((r.b2c + r.lease + r.purchase) * 100) / 100; return r; });
  const products = round(byProduct).sort((a, b) => b.total - a.total);
  const schools = round(bySchool).sort((a, b) => b.total - a.total);
  const months = round(byMonth).sort((a, b) => a.key.localeCompare(b.key));
  const sum = f => Math.round(products.reduce((a, r) => a + r[f], 0) * 100) / 100;
  return { year: year, totals: { b2c: sum('b2c'), lease: sum('lease'), purchase: sum('purchase'), tax: sum('tax'), refunds: Math.round(refunds * 100) / 100 },
    products: products, schools: schools, months: months, syncedAt: PropertiesService.getScriptProperties().getProperty('SALES_SYNC_AT') || '' };
}

/**
 * Run once from the editor. Safe to run again: it only creates what is
 * missing. Creates the "Pangia - Data" sheet, installs the triggers and
 * builds the first snapshot.
 */
function setupPangiaV2() {
  const folder = pangiaFolder_();

  let ss;
  const existing = folder.getFilesByName(CONFIG.DATA_SHEET_NAME);
  if (existing.hasNext()) {
    ss = SpreadsheetApp.openById(existing.next().getId());
  } else {
    ss = SpreadsheetApp.create(CONFIG.DATA_SHEET_NAME);
    DriveApp.getFileById(ss.getId()).moveTo(folder);
  }

  const tabs = {
    'Registered Info': ['School'].concat(REG_FIELDS.map(f => f.label)).concat(['Updated At', 'Updated By']),
    'History': ['Id', 'Timestamp', 'School', 'Field', 'Old Value', 'New Value', 'By Email', 'By Name', 'Undone'],
    'Activity': ['Timestamp', 'School', 'Tag', 'Text', 'Actor'],
    'Reminders': ['School', 'End Date', 'Days Before', 'Sent At'],
    'Contract Docs': ['School', 'Title', 'Kind', 'Type', 'URL', 'Signed']
  };
  Object.keys(tabs).forEach(name => {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, tabs[name].length).setValues([tabs[name]])
        .setBackground('#054D80').setFontColor('#ffffff').setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  });
  dataSs_ = ss;
  Object.keys(MASTER_TABS).forEach(name => ensureTab_(name, MASTER_TABS[name]));
  const blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);
  // Plain text, so dates, phone numbers and ZIP codes are stored exactly as typed.
  ss.getSheetByName('Registered Info').getRange('A:J').setNumberFormat('@');
  ss.getSheetByName('History').getRange('C:F').setNumberFormat('@');

  contractsSheet_();

  ScriptApp.getProjectTriggers().forEach(t => {
    if (['refreshSnapshot', 'sendRenewalReminders'].indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('refreshSnapshot').timeBased().everyMinutes(15).create();
  // Renewal reminders now come from Supabase (notify-managers), so no trigger is created for them here.

  const snap = refreshSnapshot();
  Logger.log('Pangia v2 is set up. ' + snap.schools.length + ' schools found.');
}


/* ------------------------------------------------------------------ */
/* Rental schools: units out with students, from WooCommerce statuses  */
/* ------------------------------------------------------------------ */

// Order statuses that mean the units are at the school, and that they came back.
const RENTAL_OUT_STATUSES = ['delivered'];
const RENTAL_BACK_STATUSES = ['returned'];
// Line items that are not physical rental units.
const NOT_A_UNIT = /upgrade|extension|termination|transfer|fee|cleaning|assembl|disassembl|delivery|shipping|coverage|warranty|insurance/i;

/**
 * Rebuilds the Rental Moves tab from this school year's web orders:
 * a delivered order puts its units at the school, a returned one takes them back.
 * Units come out of (and go back to) the school's own storage location when it has one.
 * Rows are totals per day, school and product, so the tab stays small.
 */
function buildRentalMoves_(orderRows, linesById) {
  const now = new Date();
  const yearStart = ymd_(new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1));
  const products = readProducts_();
  const storage = {};
  readGeo_().storage.filter(st => st.status === 'Active').forEach(st => { const k = schoolKey_(st.school); if (!storage[k]) storage[k] = 'wh:' + st.id; });
  const pick = {};
  const add = (day, type, from, to, pid, qty) => {
    const k = [day, type, from, to, pid].join('|');
    pick[k] = (pick[k] || 0) + qty;
  };
  orderRows.forEach(r => {
    const status = String(r[3] || '');
    const out = RENTAL_OUT_STATUSES.indexOf(status) !== -1, back = RENTAL_BACK_STATUSES.indexOf(status) !== -1;
    if (!out && !back) return;
    const placed = String(dateOnly_(r[2]));
    if (placed < yearStart || !r[7]) return;
    const school = String(r[7]);
    const home = storage[schoolKey_(school)] || 'rentals';
    const changed = String(r[17] || '').slice(0, 10) || placed;
    (linesById[String(r[0])] || []).forEach(l => {
      const name = String(l[4] || '');
      if (NOT_A_UNIT.test(name)) return;
      const p = matchProduct_(name, products);
      if (!p || p.id === 'p-unit') return;
      const qty = Number(l[5]) || 0;
      if (qty <= 0) return;
      if (out) add(changed, 'Shipment', home, 'school:' + school, p.id, qty);
      else { add(placed, 'Shipment', home, 'school:' + school, p.id, qty); add(changed, 'Pickup', 'school:' + school, home, p.id, qty); }
    });
  });
  const stamp = new Date();
  const rows = Object.keys(pick).map((k, i) => {
    const [day, type, from, to, pid] = k.split('|');
    return ['wc-' + (i + 1), day, type, pid, pick[k], from, to, 'Web orders',
      type === 'Shipment' ? 'Rental deliveries from WooCommerce (Delivered)' : 'Rental pickups from WooCommerce (Returned)', 'WooCommerce', stamp, 'Pangia sync'];
  });
  const sh = ensureTab_('Rental Moves', MASTER_TABS['Rental Moves']);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 12).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, 12).setValues(rows);
  CacheService.getScriptCache().remove('inv_v1');
  Logger.log('Rental moves: ' + rows.length + ' rows since ' + yearStart + '.');
}


/* ------------------------------------------------------------------ */
/* Season command center: delivery and collection progress per school  */
/* ------------------------------------------------------------------ */

const SEASON_DONE = { delivery: ['delivered', 'completed', 'returned'], fall: ['returned'], spring: ['returned'] };
const SEASON_POOL = { delivery: ['processing', 'on-hold', 'delivered', 'completed', 'returned'], fall: ['delivered', 'completed', 'returned'], spring: ['delivered', 'completed', 'returned'] };
// Which rental terms each collection picks up. Blank terms count toward spring.
const SEASON_TERMS = { fall: ['Fall'], spring: ['Spring', 'Academic year', ''] };

function apiSeason_(user, payload) {
  if (!(can_(user, 'logs') || can_(user, 'inventory'))) throw userError_('Your role cannot open the season board.');
  const mode = ['fall', 'spring'].indexOf(payload.mode) !== -1 ? payload.mode : payload.mode === 'collection' ? (new Date().getMonth() >= 9 || new Date().getMonth() <= 1 ? 'fall' : 'spring') : 'delivery';
  const cache = CacheService.getScriptCache();
  const hit = cache.get('season_v1_' + mode);
  // Term-based collections need the Term column, filled by a full re-sync.
  let out = hit ? JSON.parse(hit) : null;
  if (!out) {
    out = buildSeason_(mode);
    const json = JSON.stringify(out);
    if (json.length < 95000) cache.put('season_v1_' + mode, json, 300);
  }
  out.schools = out.schools.filter(s => inScope_(user, s.school) || can_(user, 'directory'));
  return out;
}

function buildSeason_(mode) {
  const now = new Date();
  const yearStart = ymd_(new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1));
  const products = readProducts_();
  // Units per order, from the line items that are real rental units.
  const units = {};
  const terms = SEASON_TERMS[mode];
  finRows_('Sales Lines', 9).rows.forEach(l => {
    if (!l[0] || String(dateOnly_(l[1])) < yearStart) return;
    if (terms && terms.indexOf(String(l[8] || '')) === -1) return;
    const name = String(l[4] || '');
    if (NOT_A_UNIT.test(name)) return;
    const p = matchProduct_(name, products);
    if (!p || p.id === 'p-unit') return;
    units[String(l[0])] = (units[String(l[0])] || 0) + (Number(l[5]) || 0);
  });
  // Move-in and move-out dates from each school's registered info.
  const dates = {};
  try {
    const sh = dataSheet_('Registered Info');
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, REG_FIELDS.length + 3).getValues().forEach(r => {
      if (!r[0]) return;
      const reg = rowToReg_(r);
      dates[schoolKey_(r[0])] = { moveIn: reg.moveIn, moveOut: reg.moveOut };
    });
  } catch (e) { console.warn('Registered info read failed: ' + e); }

  const pool = SEASON_POOL[mode], done = SEASON_DONE[mode];
  const by = {}, daily = {};
  const today = ymd_(now), since = ymd_(new Date(now.getTime() - 20 * 86400000));
  finRows_('Sales Orders', 22).rows.forEach(r => {
    if (!r[0] || String(dateOnly_(r[2])) < yearStart) return;
    const id = String(r[0]), status = String(r[3] || '');
    if (!units[id] || pool.indexOf(status) === -1) return;
    const school = String(r[7] || 'School not matched');
    const s = by[school] = by[school] || { school: school, orders: 0, done: 0, units: 0, unitsDone: 0, lastDone: '' };
    s.orders++; s.units += units[id];
    if (done.indexOf(status) !== -1) {
      s.done++; s.unitsDone += units[id];
      const d = String(r[17] || '').slice(0, 10);
      if (d > s.lastDone) s.lastDone = d;
      if (d >= since && d <= today) daily[d] = (daily[d] || 0) + 1;
    }
  });
  const schools = Object.keys(by).map(k => {
    const s = by[k], dt = dates[schoolKey_(k)] || {};
    const due = mode === 'delivery' ? dt.moveIn || '' : mode === 'spring' ? dt.moveOut || '' : '';
    s.due = due;
    s.remaining = s.orders - s.done;
    s.pct = s.orders ? Math.round(s.done / s.orders * 100) : 0;
    s.state = !s.remaining ? 'Done' : due && due < today ? 'Behind' : !s.done ? 'Not started' : 'In progress';
    return s;
  }).sort((a, b) => ({ Behind: 0, 'In progress': 1, 'Not started': 2, Done: 3 }[a.state] - { Behind: 0, 'In progress': 1, 'Not started': 2, Done: 3 }[b.state]) || b.remaining - a.remaining);
  const days = [];
  for (let t = now.getTime() - 20 * 86400000; t <= now.getTime(); t += 86400000) { const d = ymd_(new Date(t)); days.push({ d: d, n: daily[d] || 0 }); }
  const sum = f => schools.reduce((a, s) => a + s[f], 0);
  return {
    mode: mode, since: yearStart, builtAt: new Date().toISOString(), syncedAt: PropertiesService.getScriptProperties().getProperty('SALES_SYNC_AT') || '',
    totals: { orders: sum('orders'), done: sum('done'), units: sum('units'), unitsDone: sum('unitsDone'), behind: schools.filter(s => s.state === 'Behind').length },
    days: days, schools: schools
  };
}


/* ------------------------------------------------------------------ */
/* Restock planner: last season's demand vs what is on hand            */
/* ------------------------------------------------------------------ */

function apiRestock_(user) {
  if (!can_(user, 'inventory')) throw userError_('Your role cannot open the restock planner.');
  const cache = CacheService.getScriptCache();
  const hit = cache.get('restock_v5');
  if (hit) return JSON.parse(hit);
  const out = buildRestock_();
  const json = JSON.stringify(out);
  if (json.length < 95000) cache.put('restock_v5', json, 1800);
  return out;
}

// Season a sales line belongs to, as the year it starts (2026 = 2026-27).
// Students order from spring for the fall, so the season turns over on March 1.
// A Fall rental ordered in January or February is still next season.
function restockSeason_(day, term) {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7));
  if (m >= 3) return y;
  return term === 'Fall' ? y : y - 1;
}

function buildRestock_() {
  const now = new Date();
  const y = now.getMonth() >= 2 ? now.getFullYear() : now.getFullYear() - 1;
  const products = readProducts_();
  const pname = {}; products.forEach(p => { pname[p.id] = p.name; });
  const counted = ['processing', 'on-hold', 'delivered', 'completed', 'returned'];
  const status = {};
  finRows_('Sales Orders', 22).rows.forEach(r => { if (r[0]) status[String(r[0])] = String(r[3] || ''); });
  const rows = {};
  const row = (school, pid) => {
    const k = schoolKey_(school) + '|' + pid;
    return rows[k] = rows[k] || { school: school, product: pid, productName: pname[pid] || pid, atSchool: null, inStorage: 0,
      t: { last: { fall: 0, spring: 0, summer: 0, year: 0, sold: 0 }, now: { fall: 0, spring: 0, summer: 0, year: 0, sold: 0 } } };
  };
  const add = (day, school, name, term, q) => {
    // Loft configurations are a setup service on the school's own beds, not units to buy.
    if (!school || NOT_A_UNIT.test(name) || /configuration/i.test(name)) return;
    const p = matchProduct_(name, products);
    if (!p || p.id === 'p-unit') return;
    const season = restockSeason_(day, term);
    const which = season === y ? 'now' : season === y - 1 ? 'last' : '';
    if (!which) return;
    const b = row(school, p.id).t[which];
    // Bought outright: doesn't come back. A line with no term is a rental with the term
    // missing (older orders), so it counts as a year-long rental.
    if (term === 'Purchase' || /purchase/i.test(name)) b.sold += q;
    else if (term === 'Fall') b.fall += q;
    else if (term === 'Spring') b.spring += q;
    else if (term === 'Summer') b.summer += q;
    else b.year += q;
  };
  const wooMonths = {};
  finRows_('Sales Lines', 9).rows.forEach(l => {
    if (!l[0] || counted.indexOf(status[String(l[0])]) === -1) return;
    const day = String(dateOnly_(l[1]));
    wooMonths[schoolKey_(l[2]) + '|' + day.slice(0, 7)] = true;
    add(day, String(l[2] || ''), String(l[4] || ''), String(l[8] || ''), Number(l[5]) || 0);
  });
  // Orders from the old website (ImportOldSales.gs), only for months WooCommerce doesn't
  // already have for that school, so nothing is counted twice.
  finRows_('Old Site Sales', 5).rows.forEach(l => {
    if (!l[0]) return;
    const day = String(dateOnly_(l[0]));
    if (wooMonths[schoolKey_(l[1]) + '|' + day.slice(0, 7)]) return;
    add(day, String(l[1] || ''), String(l[2] || ''), String(l[3] || ''), Number(l[4]) || 0);
  });
  // Rental stock still free at each school (Inventory Dashboard) and units in the school's storage (shipments log).
  getSnapshot_().schools.forEach(s => (s.products || []).forEach(pr => {
    const p = matchProduct_(pr.label, products);
    if (!p || pr.inStock == null) return;
    const r = row(s.name, p.id);
    r.atSchool = (r.atSchool || 0) + pr.inStock;
  }));
  inventoryState_().locations.filter(l => l.kind === 'warehouse' && l.school).forEach(l => {
    Object.keys(l.items).forEach(pid => { if (l.items[pid] > 0) row(l.school, pid).inStorage += l.items[pid]; });
  });
  // Rented units come back, so a school needs only as many as are out at the busiest point:
  // year-long rentals plus the larger of fall-only and spring-only (or summer, if bigger).
  // Sold units don't come back.
  const peak = b => Math.max(b.year + Math.max(b.fall, b.spring), b.summer);
  const out = Object.keys(rows).map(k => {
    const r = rows[k];
    const lastRent = peak(r.t.last), nowRent = peak(r.t.now);
    return { school: r.school, product: r.product, productName: r.productName,
      last: lastRent + r.t.last.sold, now: nowRent + r.t.now.sold,
      lastRent: lastRent, nowRent: nowRent, lastSold: r.t.last.sold, nowSold: r.t.now.sold,
      owned: Math.max(lastRent, nowRent), atSchool: r.atSchool, inStorage: r.inStorage };
  }).filter(r => r.last || r.now || r.atSchool || r.inStorage);
  return {
    lastSeason: (y - 1) + '-' + String(y).slice(2), thisSeason: y + '-' + String(y + 1).slice(2), since: y + '-03-01',
    rows: out, builtAt: new Date().toISOString()
  };
}


/* ------------------------------------------------------------------ */
/* New school onboarding checklist                                     */
/* ------------------------------------------------------------------ */

// Items marked auto are ticked from data already in Pangia; the rest are ticked by hand.
const ONBOARDING_GROUPS = ['Contract and billing', 'Website and marketing', 'Operations', 'Stock'];
const ONBOARDING_ITEMS = [
  { id: 'contract', group: 0, label: 'Contract dates entered', auto: true },
  { id: 'pdf', group: 0, label: 'Signed contract PDF linked', auto: true },
  { id: 'billing', group: 0, label: 'Billing set up (lease billing terms, or students pay online)', auto: true },
  { id: 'tax', group: 0, label: 'Sales tax rate set for the school', auto: true },
  { id: 'exempt', group: 0, label: 'Tax exemption certificate on file, if the school is exempt' },
  { id: 'site', group: 1, label: 'School page live on collegeproducts.com' },
  { id: 'pricing', group: 1, label: 'Products and prices set on the school page' },
  { id: 'dates', group: 1, label: 'Move-in and move-out dates entered', auto: true },
  { id: 'klaviyo', group: 1, label: 'School dates added in Klaviyo' },
  { id: 'kit', group: 1, label: 'Marketing kit made', auto: true },
  { id: 'launch', group: 1, label: 'Launch emails and social posts sent to the school' },
  { id: 'contact', group: 2, label: 'Main school contact added', auto: true },
  { id: 'cm', group: 2, label: 'Campus Manager assigned in Users & Roles', auto: true },
  { id: 'storage', group: 2, label: 'Storage location set up', auto: true },
  { id: 'logs', group: 2, label: 'CM, delivery and collection logs created', auto: true },
  { id: 'plan', group: 3, label: 'Units planned for the first season' },
  { id: 'dash', group: 3, label: 'School added to the Inventory Dashboard', auto: true },
  { id: 'shipped', group: 3, label: 'First shipment to the school logged', auto: true },
  { id: 'count', group: 3, label: 'Opening count done at the school' }
];

function readOnboarding_() {
  return finRows_('Onboarding', 6).rows.map((r, i) => ({ row: i + 2, school: String(r[0] || ''), item: String(r[1] || ''), done: String(r[2]) === 'Y', by: String(r[3] || ''), at: iso_(r[4]), note: String(r[5] || '') }))
    .filter(r => r.school && r.item);
}

/** Data the auto checks need, read once. */
function onboardingCtx_() {
  const kitKeys = {};
  readAssets_().filter(a => a.status !== 'Archived' && a.category === 'Marketing kit').forEach(a =>
    String(a.tags || '').split(',').forEach(t => { kitKeys[schoolKey_(t.replace(/^\s*school:/i, ''))] = true; }));
  const shipped = {};
  inventoryState_().shipments.forEach(sh => { const m = /^school:(.*)$/.exec(sh.to || ''); if (m && sh.type !== 'Count') shipped[schoolKey_(m[1])] = true; });
  return {
    snap: getSnapshot_().schools, tax: readSchoolTax_().byName, terms: readTerms_(), contacts: readContacts_(),
    users: readUsers_(), storage: readGeo_().storage, kitKeys: kitKeys, shipped: shipped, rows: readOnboarding_()
  };
}

function onboardingFor_(schoolName, ctx) {
  const key = schoolKey_(schoolName);
  const s = ctx.snap.filter(x => x.name === schoolName)[0] || ctx.snap.filter(x => schoolKey_(x.name) === key)[0] || {};
  const c = s.contract || null;
  const reg = readRegisteredInfo_(schoolName) || {};
  const lease = c && /lease/i.test(c.type || '');
  const auto = {
    contract: !!(c && c.start && c.end),
    pdf: !!(c && c.pdf),
    billing: !!c && (!lease || ctx.terms.some(t => namesMatch_(t.school, schoolName))),
    tax: !!ctx.tax[key],
    dates: !!(reg.moveIn && reg.moveOut),
    kit: !!ctx.kitKeys[key],
    contact: ctx.contacts.some(ct => ct.status === 'Active' && namesMatch_(ct.school, schoolName)),
    cm: ctx.users.some(u => u.status === 'Active' && u.role === 'Campus Manager' && u.schoolScope.some(sc => namesMatch_(sc, schoolName))),
    storage: ctx.storage.some(st => st.status === 'Active' && namesMatch_(st.school, schoolName)),
    logs: !!(s.cmLogUrl && s.deliveryLogUrl && s.collectionLogUrl),
    dash: !!(s.products && s.products.length),
    shipped: !!ctx.shipped[key]
  };
  const mine = ctx.rows.filter(r => schoolKey_(r.school) === key);
  const start = mine.filter(r => r.item === '_start')[0] || null;
  const items = ONBOARDING_ITEMS.map(it => {
    const m = mine.filter(r => r.item === it.id)[0];
    const isAuto = !!(it.auto && auto[it.id]);
    return { id: it.id, group: it.group, label: it.label, auto: isAuto, done: isAuto || !!(m && m.done),
      by: m && m.done && !isAuto ? m.by : '', at: m && m.done && !isAuto ? m.at : '', note: m ? m.note : '' };
  });
  const done = items.filter(i => i.done).length;
  return { started: !!start, startedAt: start ? start.at : '', startedBy: start ? start.by : '', groups: ONBOARDING_GROUPS, items: items, done: done, total: items.length };
}

function apiOnboarding_(user) {
  if (!can_(user, 'onboarding')) throw userError_('Your role cannot open onboarding.');
  const ctx = onboardingCtx_();
  const started = {};
  ctx.rows.filter(r => r.item === '_start').forEach(r => { started[r.school] = true; });
  const names = scopedSchools_(user).map(s => s.name);
  return {
    schools: Object.keys(started).filter(n => names.some(x => schoolKey_(x) === schoolKey_(n))).map(n => {
      const o = onboardingFor_(n, ctx);
      const groups = ONBOARDING_GROUPS.map((g, gi) => { const its = o.items.filter(i => i.group === gi); return { name: g, done: its.filter(i => i.done).length, total: its.length }; });
      return { school: n, startedAt: o.startedAt, startedBy: o.startedBy, done: o.done, total: o.total, groups: groups,
        next: (o.items.filter(i => !i.done)[0] || {}).label || '' };
    }).sort((a, b) => (a.done / a.total) - (b.done / b.total) || a.school.localeCompare(b.school)),
    all: names
  };
}

function apiSaveOnboarding_(user, payload) {
  if (!can_(user, 'onboarding')) throw userError_('Your role cannot change onboarding.');
  const name = cleanText_(payload.school, 200);
  const school = scopedSchools_(user).find(s => s.name === name);
  if (!school) throw userError_('That school was not found, or it is not assigned to you.');
  const item = String(payload.item || '');
  if (item !== '_start' && !ONBOARDING_ITEMS.some(i => i.id === item)) throw userError_('Unknown checklist item.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const t = finRows_('Onboarding', 6);
    const key = schoolKey_(name);
    if (payload.remove && item === '_start') {
      // Stop tracking: drop every row for this school, bottom up.
      t.rows.map((r, i) => ({ r: r, i: i })).filter(x => schoolKey_(x.r[0]) === key).reverse().forEach(x => t.sheet.deleteRow(x.i + 2));
    } else {
      const row = [name, item, payload.done === false ? 'N' : 'Y', user.name || user.email, new Date(), cleanText_(payload.note, 300)];
      const i = t.rows.findIndex(r => schoolKey_(r[0]) === key && String(r[1]) === item);
      if (i === -1) t.sheet.appendRow(row); else t.sheet.getRange(i + 2, 1, 1, 6).setValues([row]);
    }
  } finally { lock.releaseLock(); }
  return onboardingFor_(name, onboardingCtx_());
}

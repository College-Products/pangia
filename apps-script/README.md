# Apps Script backend (current, being replaced by Supabase)

`Code.gs` is the live backend from the "CP Pangia" Apps Script project, with one change: the hidden page's private content is blanked out. Never add it back to this repo.

Not included on purpose, because they hold contact details and business figures and have already been run once:
ImportMaster.gs, ImportContracts.gs, ImportContractDocs.gs, ImportLocations.gs, ImportInvoicing.gs, ImportAssets.gs, ImportOldSales.gs.
Their data is already in the "Pangia - Data" Google Sheet, which is the source for the Supabase import.

Secrets (WooCommerce keys, etc.) live in Script Properties, never in code.

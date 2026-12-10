// Pangia settings. None of these values are secret: every request is checked on the server.
window.PANGIA_CONFIG = {
  // Google Sign-In client ID (Google Cloud project "Pangia")
  CLIENT_ID: '645747071160-hlfttc5cr7c7pvtomcckqigkt2glqd3i.apps.googleusercontent.com',

  // The Apps Script web app URL that ends in /exec
  API_URL: 'https://script.google.com/macros/s/AKfycbz6I0vdqZwdfW9hS5jSJEwILvdXFhvzHPi1se550fDevTu4JAnRPxPnb4mDjGDA4-Qm/exec',

  // Supabase (moving over one area at a time). The publishable key is meant for browsers:
  // row-level security in the database decides what each person can see.
  SUPABASE_URL: 'https://qqjsaqcgaxmwivswkxdp.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_nUxAqqYYh6ikG0596Hd0mw_FM3qgg0i',

  // On for local testing only. The live site keeps using Apps Script until this is switched on for everyone.
  USE_SUPABASE: location.hostname === 'localhost'
};
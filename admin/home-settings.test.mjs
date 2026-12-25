import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homeSettings } from './home-settings.mjs';

const original = readFileSync(new URL('../themes/liubai/_config.yml', import.meta.url),'utf8');
test('scene changes leave existing header settings, content and other enable keys intact', () => {
  const {hero} = homeSettings(original);
  assert.equal(homeSettings(original, hero).text, original);
  const edit = {speed:137, depth:0, effects:false, enable:false, once_per_session:false,
    accent:'stone', birds:false, boat:true, sun_size:93, transition:'fade',
    shortcuts:false, projects:'rows', tilt:0, motion3d:false, shore:false, mark:'porcelain', rpm:6, mark_size:85};
  const {text} = homeSettings(original,edit);
  assert.deepEqual(homeSettings(text).hero,{...hero,...edit});
  const unchanged = input => input.split('\n').filter(line =>
    /^  (image|image_night|tone_day|tone_night|tagline|vertical|height|scrim):/.test(line));
  assert.deepEqual(unchanged(text), unchanged(original));
  assert.equal(text.slice(text.indexOf('\ncards:')),original.slice(original.indexOf('\ncards:')));
});

test('miniatures can be tuned and disabled without changing the hero or rotor', () => {
  const {hero} = homeSettings(original);
  const parts = {model_archive:false, model_lab:false, model_links:false, model_journal:false};
  const edit = {...parts, models:false, model_lines:false, model_motion:false,
    model_follow:false, model_orbit:0, model_size:65, model_opacity:25, model_speed:180};
  const {text} = homeSettings(original,edit);
  assert.deepEqual(homeSettings(text).hero,{...hero,...edit});
  const changed = homeSettings(text,{models:true,model_links:true});
  assert.deepEqual(homeSettings(changed.text).hero,{...hero,...edit,models:true,model_links:true});
  assert.equal(homeSettings(changed.text,hero).text,original);
});

test('settings reject malformed values and round-trip quoted user text', () => {
  for (const data of [{speed:0},{tilt:-2},{depth:'50'},{projects:'x'},{effects:'false'},
                      {motion3d:'yes'},{mark:'other'},{mark_size:500},{rpm:0},{rpm:10},
                      {models:1},{model_links:'yes'},{model_motion:'false'},{model_lines:null},
                      {model_orbit:-1},{model_orbit:141},{model_follow:'on'},
                      {model_size:64},{model_size:121},{model_speed:0},{model_speed:181},
                      {model_opacity:24},{model_opacity:101},{model_opacity:'90'},
                      {image:'../bad'},{unknown:true}]) assert.throws(()=>homeSettings(original,data));
  const tagline='A: "山水" # 01';
  const {text}=homeSettings(original,{tagline});
  assert.equal(homeSettings(text).hero.tagline,tagline);
});

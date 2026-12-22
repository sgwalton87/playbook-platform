import {solveLocalCaptcha} from "./helpers/solveLocalCaptcha";
import {test,expect,devices} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {randomUUID} from 'node:crypto';
import {assertLocalSyntheticAuthTarget} from './helpers/assertLocalSyntheticAuthTarget.mjs';

test('private record follows a learner across desktop and mobile sessions',async({browser})=>{
  assertLocalSyntheticAuthTarget();
  const baseURL=process.env.PLAYWRIGHT_BASE_URL!;
  const admin=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const email='mobile-'+randomUUID()+'@example.com';
  const password=randomUUID()+'A!7';
  const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{role:'scholar',profile_mode:'scholar',synthetic:true}});
  if(error||!data.user) throw Error('Synthetic learner setup failed');
  const id=data.user.id;
  const profile=await admin.from('profiles').upsert({id,username:'mobile'+id.slice(0,8),full_name:'Portable Learner',role:'scholar',profile_mode:'scholar',onboarding_completed:true,is_active:true});
  if(profile.error) throw Error(profile.error.message);
  const entry=await admin.from('achievement_badges').insert({user_id:id,badge_key:'portable',badge_name:'PortableBadge',description:'Fixture',source_type:'fixture',source_id:'portable'});
  if(entry.error) throw Error(entry.error.message);
  for(const device of ['Desktop Chrome','Pixel 5']){
    const ctx=await browser.newContext({...devices[device],baseURL});
    try {
      const page=await ctx.newPage();
      await page.goto('/login');
      await page.getByLabel('Email',{exact:true}).fill(email);
      await page.getByLabel('Password',{exact:true}).fill(password);
      await solveLocalCaptcha(page);
      await page.getByRole('button',{name:'Log In',exact:true}).click();
      await page.waitForURL(/\/dashboard/,{timeout:30000});
      await page.reload();
      for(const route of ['export','learning']){
        const r=await ctx.request.get('/api/record/'+route);
        expect(r.status()).toBe(200);
        expect((await r.json()).badges.some((b:{name:string})=>b.name==='PortableBadge')).toBe(true);
      }
      for(const route of ['export','transcript']){
        const r=await ctx.request.post('/api/record/'+route,{form:{owner:id,mode:'attachment'}});
        expect(r.status()).toBe(200);
        expect((await r.body()).subarray(0,5).toString()).toBe('%PDF-');
      }
    } finally {await ctx.close();}
  }
});

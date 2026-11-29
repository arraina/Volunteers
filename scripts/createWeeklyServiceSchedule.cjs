// Preview by default; --apply creates the requested service group and 26 open Sundays.
// Existing tasks and assignments are never overwritten.
const auth = require('../node_modules/firebase-tools/lib/auth');
const { DEFINITIONS, GROUP_ID, easternStart, taskId } = require('../functions/weeklyServices');
(async () => {
  const account=auth.getGlobalDefaultAccount(); if(!account)throw new Error('Firebase login required');
  const token=await auth.getAccessToken(account.tokens.refresh_token,['https://www.googleapis.com/auth/cloud-platform']);
  const root='https://firestore.googleapis.com/v1/projects/temple-volunteers-8ff23/databases/(default)/documents';
  const headers={Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'};
  const firstDate='2026-11-29'; const definitions=[];
  for(let week=0;week<26;week++){const day=new Date(firstDate+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+week*7);const date=day.toISOString().slice(0,10);for(const definition of DEFINITIONS)definitions.push({definition,date,id:taskId(definition,date)});}
  console.log(JSON.stringify({groupId:GROUP_ID,firstSunday:firstDate,lastSunday:definitions[definitions.length-1].date,sundays:26,subtasks:definitions.length,reminderHoursBefore:[24],initialAssignments:'empty',timesEastern:DEFINITIONS.map(item=>({title:item.title,hour:item.hour,capacity:item.slots.length}))}));
  if(!process.argv.includes('--apply'))return;
  const encode=v=>v===null?{nullValue:null}:typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(v)}:typeof v==='string'?{stringValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,v])=>[k,encode(v)]))}};
  const docName=(collection,id)=>root.replace('https://firestore.googleapis.com/v1/','')+'/'+collection+'/'+id;
  const read=await fetch(root+':batchGet',{method:'POST',headers,body:JSON.stringify({documents:[docName('weeklyServiceGroups',GROUP_ID),...definitions.map(item=>docName('tasks',item.id))]})});if(!read.ok)throw new Error('Existing schedule read failed '+read.status);
  const result=await read.json();const found=new Map(result.filter(item=>item.found).map(item=>[item.found.name,item.found]));
  const write=(collection,id,data)=>({update:{name:docName(collection,id),fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,encode(v)]))},currentDocument:{exists:false},updateTransforms:[{fieldPath:'createdAt',setToServerValue:'REQUEST_TIME'},{fieldPath:'updatedAt',setToServerValue:'REQUEST_TIME'}]});
  const writes=[];
  if(!found.has(docName('weeklyServiceGroups',GROUP_ID)))writes.push(write('weeklyServiceGroups',GROUP_ID,{title:'Sunday Deity Services',active:true,firstDate,createdBy:account.user.email}));
  for(const {definition,date,id} of definitions){if(found.has(docName('tasks',id)))continue;const task=write('tasks',id,{title:`Sunday Deity Services — ${definition.title}`,description:`Weekly Sunday service. Roles: ${definition.slots.join(', ')}. Sign up at https://arraina.github.io/Volunteers/service/${GROUP_ID}`,eventId:null,eventName:null,location:'',skillsNeeded:[],volunteersNeeded:definition.slots.length,assignedVolunteers:[],openForSignup:true,status:'open',recurrence:'weekly',seriesId:`${GROUP_ID}_${definition.key}`,serviceGroupId:GROUP_ID,serviceSubtaskKey:definition.key,serviceSlotLabels:definition.slots,serviceAssignments:{},reminderHoursBefore:[24],createdBy:account.user.email});task.update.fields.startDateTime={timestampValue:easternStart(date,definition.hour).toISOString()};task.update.fields.endDateTime={nullValue:null};writes.push(task);}
  if(writes.length){const response=await fetch(root+':commit',{method:'POST',headers,body:JSON.stringify({writes})});if(!response.ok)throw new Error('Schedule creation failed '+response.status+' '+await response.text());}
  const check=await fetch(root+':batchGet',{method:'POST',headers,body:JSON.stringify({documents:definitions.map(item=>docName('tasks',item.id))})});if(!check.ok)throw new Error('Schedule verification read failed');const verified=await check.json();
  if(verified.length!==130||verified.some(item=>!item.found))throw new Error('Schedule verification failed');
  for(const item of verified){const fields=item.found.fields;if(fields.serviceGroupId?.stringValue!==GROUP_ID||JSON.stringify(fields.reminderHoursBefore?.arrayValue?.values)!==JSON.stringify([{integerValue:'24'}]))throw new Error('Unexpected existing service settings; inspect before proceeding');}
  console.log(JSON.stringify({createdDocuments:writes.length,verifiedTasks:130,existingDocumentsNotOverwritten:true}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});

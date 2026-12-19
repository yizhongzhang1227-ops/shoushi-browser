/* Work with positions in just one static-camera sequence. No identity matching. */
(function(root){
 function overlap(a,b){
  let area=r=>(r[2]-r[0])*(r[3]-r[1])
  let i=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]))
  return i/(area(a)+area(b)-i||1)
 }
 function near(a,b){
  let shift=Math.hypot(a[0]+a[2]-b[0]-b[2],a[1]+a[3]-b[1]-b[3])/2
  // A small, distant box must not be allowed to travel an entire body width.
  let step=Math.min(.105,.28*Math.min(a[2]-a[0],b[2]-b[0],a[3]-a[1],b[3]-b[1]))
  return shift<=step && overlap(a,b)>=.5
 }
 // Compare whole-image luminance only, never object or identity features.
 function sameStill(a,b){
  if(!a||!b||a.length!==b.length||!a.length)return false
  let sum=0,count=0
  for(let j=0;j<a.length;j++){
    let d=Math.abs(a[j]-b[j])
    sum+=d
    if(d>5)count++
  }
  return sum/a.length<1.1 && count<=a.length*.01
 }
 function decide(list,minimum){
  if(!Number.isFinite(minimum)||minimum<3||minimum>60) throw Error('停留门槛为 3 至 60 秒')
  if(list.length<1||list.length>24)throw Error('请使用 1 至 24 张图片')
  let seen=new Set(), previews=[],tracks=[], events=[],frames=[], prior=null
  for(let [i,row] of list.entries()){
   if(!Number.isFinite(row.sec)||row.sec<0||row.sec>86400||(i&&row.sec<=prior.sec))throw Error('每张时间必须严格递增，且序列不超过 24 小时')
   let duplicate=seen.has(row.fingerprint)||previews.some(p=>sameStill(p,row.preview))
   if(row.preview)previews.push(row.preview)
   seen.add(row.fingerprint)
   let gap=!!prior&&(row.sec-prior.sec>6||row.camera!==prior.camera)
   if(gap||duplicate)tracks=[]
   let priorBox=tracks.length>0
   let next=[],record={duration:0,count:0,cover:false,large:false,duplicate,gap,missing:!row.items.length,
      boxes:[],timers:[],uncertain:!!row.uncertain,limited:!!row.limited}
   if(!duplicate){
    for(let [j,t] of row.items.entries()){
     if(!t.large)continue
     if(record.boxes.some(id=>overlap(row.items[id].rect,t.rect)>.65))continue
     record.boxes.push(j);record.large=true
     events.push({index:i,kind:'large',from:i,seconds:0,count:1,slot:j})
    }
    // Assign at most one previous position to each observation, preferring
    // the best overlap first. Never use appearance as an identifier.
    let links=[],used=new Set(),pairs=new Map()
    for(let [j,t] of row.items.entries())if(t.cover){
      tracks.forEach((p,k)=>{
       if(near(p.origin,t.rect)&&near(p.last,t.rect))links.push([overlap(p.last,t.rect),j,k])
      })
    }
    links.sort((a,b)=>b[0]-a[0])
    for(let [_,j,k] of links)if(!used.has(k)&&!pairs.has(j)){
       used.add(k);pairs.set(j,tracks[k])
    }
    for(let [j,t] of row.items.entries()){
     if(!t.cover)continue
     record.cover=true
     let p=pairs.get(j)||{origin:t.rect,from:i,count:0,sent:false}
     p.last=t.rect;p.count++;next.push(p)
     let seconds=Math.round(1000*(row.sec-list[p.from].sec))/1000
     record.timers.push({slot:j,count:p.count,duration:seconds,from:p.from})
     if(p.count>record.count||p.count===record.count&&seconds>record.duration){record.duration=seconds;record.count=p.count}
     if(!p.sent&&p.count>=3&&seconds>=minimum){
      events.push({index:i,kind:'cover',from:p.from,seconds,count:p.count,slot:j})
      p.sent=true
     }
    }
   }
   record.moved=priorBox && record.cover && record.count===1
   record.interrupted=priorBox && !record.cover
   record.alert=events.some(e=>e.index===i&&e.kind==='cover')
   tracks=next;prior=row;frames.push(record)
  }
  return {events,frames}
 }
 const rules={near,sameStill,decide}
 if(typeof module!=='undefined')module.exports=rules
 else root.Rules=rules
})(globalThis)

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const {randomUUID} = require('node:crypto')
const V = require('./vertical-editor')
const root = path.resolve(process.env.BUILDER_DATA || 'data')
const assets = path.join(root,'assets')
fs.mkdirSync(assets,{recursive:true})
const read = f => JSON.parse(fs.readFileSync(f,'utf8'))
const files = ['index.html','vertical-editor.js','vertical-editor.css','vertical-editor-rail.css']
const types = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css',png:'image/png',jpg:'image/jpeg',webp:'image/webp'}
const server = http.createServer(async (req,res)=>{
  const host = '127.0.0.1:'+server.address().port
  function send(value,status=200,type='application/json'){
    res.writeHead(status,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'})
    res.end(type==='application/json'?JSON.stringify(value):value)
  }
  try {
    if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host))return send({},403)
    const url=new URL(req.url,'http://'+host)
    const key=url.pathname.slice(1)||'index.html'
    if(files.includes(key)||/^assets\/[a-f0-9-]+\.(png|webp|jpg)$/.test(key)){
      return send(fs.readFileSync(path.join(files.includes(key)?path.join(__dirname,'public'):root,key)),200,types[key.split('.').pop()])
    }
    const method=req.method
    let b={}
    if(method!=='GET'){
      if(!req.headers['content-type']?.startsWith('application/json'))return send({},415)
      let size=0, chunks=[]
      for await(const c of req){size+=c.length;if(size>12000000)return send({error:'Arquivo grande demais'},413);chunks.push(c)}
      b=JSON.parse(Buffer.concat(chunks).toString())
    }
    if(key==='api/vertical-editor/catalog'){
      return send({invites:fs.readdirSync(root).filter(f=>f.endsWith('.json')).map(f=>{
        const {slug,config}=read(path.join(root,f))
        const {mode,couples}=config.convite.vertical
        return {slug,title:config.evento.nome,mode,couples}
      })})
    }
    if(key==='api/vertical-editor/preview' && method==='POST')return send(V.renderVerticalInviteHtml(b.config,{coupleId:b.coupleId}),200,types.html)
    const create=key==='api/vertical-editor/invites' && method==='POST'
    const match=key.match(/^(api\/vertical-editor\/invites|preview|export)\/([a-z0-9-]+)(?:\/(assets))?$/)
    const slug=create?b.slug:match?.[2]
    if(typeof slug!=='string'||!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))return send({error:'Use um slug com letras minúsculas e números.'},400)
    const file=path.join(root,slug+'.json')
    function save(config){
      const record={slug,config,revision:randomUUID()}
      fs.writeFileSync(file+'.tmp',JSON.stringify(record))
      fs.renameSync(file+'.tmp',file)
      return send(record)
    }
    if(create){
      if(fs.existsSync(file))return send({error:'Este endereço já existe.'},409)
      const config=V.createVerticalInviteConfig(b)
      Object.assign(config.evento,b.event)
      return save(config)
    }
    const record=read(file)
    const config=record.config
    if(match[1]==='preview')return send(V.renderVerticalInviteHtml(config,{assetPrefix:'../',coupleId:url.searchParams.get('couple')}),200,types.html)
    if(match[1]==='export' && method==='POST'){
      const dir=path.join(root,'exports',slug,record.revision)
      for(const page of V.buildVerticalPublishPages(config)){
        const dest=path.join(dir,page.path)
        fs.mkdirSync(path.dirname(dest),{recursive:true})
        fs.writeFileSync(dest,V.renderVerticalInviteHtml(page.config,page))
      }
      for(const asset of V.getVerticalAssetPaths(config)){
        if(!/^assets\/[a-f0-9-]+\.(png|jpg|webp)$/.test(asset))continue
        fs.mkdirSync(path.join(dir,'assets'),{recursive:true})
        fs.copyFileSync(path.join(root,asset),path.join(dir,asset))
      }
      return send({folder:'data/exports/'+slug+'/'+record.revision})
    }
    if(method==='GET')return send(record)
    if(record.revision!==b.expectedRevision)return send({error:'Recarregue a versão salva.',code:'CONFIG_REVISION_CONFLICT'},409)
    if(method==='PATCH')return save(V.normalizeVerticalConfig(b.config,{slug}))
    if(method==='POST'&&match[3]){
      const section=config.convite.vertical.sections.find(s=>s.id===b.sectionId)
      const image=b.image.match(/^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/)
      if(!section||!image)return send({error:'Use PNG, JPEG ou WebP em uma seção salva.'},400)
      const src='assets/'+randomUUID()+'.'+(image[1]==='jpeg'?'jpg':image[1])
      fs.writeFileSync(path.join(root,src),Buffer.from(image[2],'base64'))
      section.image={src,x:50,y:50,width:100,height:100,rotation:0,fit:'cover'}
      return save(config)
    }
    send({},405)
  } catch(e){send({error:e.code==='ENOENT'?'Convite não encontrado':e.message},400)}
})
if(require.main===module)server.listen(3111,'127.0.0.1',()=>console.log('http://127.0.0.1:3111'))
module.exports=server

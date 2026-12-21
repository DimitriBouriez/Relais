// No fetch handler or offline cache. A click still requires the usual login.
const french=/^fr(?:-|$)/i.test(self.navigator.language)
const message=(fr,en)=>french?fr:en
const marker=value=>typeof value==='string'&&/^[0-9a-f-]{36}$/.test(value)?value:''
self.addEventListener('push',event=>{
  let data
  try{data=event.data.json()}catch{}
  const question=data?.pc||data?.test?'':marker(data?.question)
  const body=data?.test?message('Les notifications fonctionnent.','Notifications are working.'):
    data?.pc?message('Réponse attendue sur le PC','Reply needed on your PC'):
    message('Un terminal attend ta réponse.','A terminal needs your reply.')
  event.waitUntil(self.registration.showNotification('Relais',{
    body,icon:'/logo.svg',tag:'relais-'+(question|| (data?.pc?'pc':'test')),data:{question}
  }))
})

self.addEventListener('notificationclick',event=>{
  event.notification.close()
  const value=event.notification.data?.question
  const question=marker(value)
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    const existing=windows.find(c=>new URL(c.url).origin===self.location.origin)
    if(existing){
      await existing.focus()
      if(question)existing.postMessage({type:'relais-question',question})
      return
    }
    return self.clients.openWindow(question?'/#question='+question:'/')
  })())
})

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import VxeTable from 'vxe-table'
import router from './router'
// 第三方样式在前，global.css 在后，保证全局暗色覆盖能压过 Element Plus 默认样式
import 'ol/ol.css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'vxe-table/lib/style.css'
import './styles/global.css'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
app.use(router)
app.use(VxeTable)
app.mount('#app')

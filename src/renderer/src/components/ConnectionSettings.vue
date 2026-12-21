<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { CONNECTIONS, type Settings } from '../../../shared/settings'
import type { NetworkInterface, PublicAddress } from '../../../shared/types'
import { connectionLabels } from '../labels'
import { errorText, saveSettings, store } from '../store'

const props = defineProps<{ settings: Settings }>()
const interfaces = ref<NetworkInterface[]>([])
const invalid = ref('')
const address = ref<PublicAddress | null>(null)
const testing = ref(false)
const testError = ref('')

const refresh = async (): Promise<void> => {
  interfaces.value = await window.api.networkInterfaces()
}
onMounted(refresh)
watch(() => store.connection, () => {
  address.value = null
  testError.value = ''
  void refresh()
})

async function save(patch: Partial<Settings>): Promise<void> {
  invalid.value = ''
  try {
    await saveSettings(patch)
  } catch (error) {
    invalid.value = errorText(error)
  }
}
const value = (event: Event): string => (event.target as HTMLInputElement).value.trim()

async function test(): Promise<void> {
  testing.value = true
  testError.value = ''
  address.value = null
  try {
    address.value = await window.api.publicAddress()
  } catch (error) {
    testError.value = errorText(error)
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <label class="field">
    <span class="label">Connect through</span>
    <select :value="settings.connection" @change="save({ connection: value($event) as Settings['connection'] })">
      <option v-for="mode in CONNECTIONS" :key="mode" :value="mode">{{ connectionLabels[mode] }}</option>
    </select>
  </label>

  <template v-if="settings.connection === 'tor'">
    <label class="field">
      <span class="label">Tor address</span>
      <input class="text" :value="settings.torAddress" spellcheck="false" @change="save({ torAddress: value($event) })" />
    </label>
    <p class="meta">Uses the Tor service on this computer. YouTube refuses many Tor addresses, so SourceTube tries several. Expect it to be slow and to fail sometimes.</p>
  </template>

  <template v-else-if="settings.connection === 'vpn'">
    <label class="field">
      <span class="label">VPN interface</span>
      <select :value="settings.vpnInterface" @focus="refresh" @change="save({ vpnInterface: value($event) })">
        <option value="">Choose one</option>
        <option v-if="settings.vpnInterface && !interfaces.some((i) => i.name === settings.vpnInterface)" :value="settings.vpnInterface">
          {{ settings.vpnInterface }} (not connected)
        </option>
        <option v-for="item in interfaces" :key="item.name" :value="item.name">
          {{ item.name }} ({{ item.address }}){{ item.likelyVpn ? ', looks like a VPN' : '' }}
        </option>
      </select>
    </label>
    <p class="meta">Connect your VPN first, then choose its interface, usually named like wg0 or tun0. Site names are looked up through the VPN too: with your system's DNS server if it is inside the VPN, or else with Quad9.</p>
  </template>

  <template v-else-if="settings.connection === 'proxy'">
    <label class="field">
      <span class="label">Proxy address</span>
      <input class="text" :value="settings.proxyUrl" spellcheck="false" placeholder="socks5://127.0.0.1:1080" @change="save({ proxyUrl: value($event) })" />
    </label>
    <p class="meta">SOCKS5 or HTTP. With a login: socks5://name:password@host:port. The password is stored unencrypted.</p>
  </template>

  <p v-if="invalid" class="error" role="alert">{{ invalid }}</p>

  <label v-if="settings.connection !== 'direct'" class="field">
    <span class="label">Block if down</span>
    <span class="check">
      <input type="checkbox" :checked="settings.blockIfDown" @change="save({ blockIfDown: ($event.target as HTMLInputElement).checked })" />
      <span :class="settings.blockIfDown ? 'meta' : 'error'">
        {{ settings.blockIfDown ? 'Stop all traffic until the connection is back' : 'Off: your normal connection is used when this one is down' }}
      </span>
    </span>
  </label>

  <div class="field">
    <span class="label">Public address</span>
    <div>
      <button :disabled="testing || store.connection?.blocked" @click="test">{{ testing ? 'Testing…' : 'Test connection' }}</button>
      <p v-if="address" role="status"><code>{{ address.ip }}</code> {{ address.isTor ? 'This is a Tor address.' : 'This is not a Tor address.' }}</p>
      <p v-else-if="testError" class="error" role="alert">{{ testError }}</p>
      <p v-else class="meta">Asks check.torproject.org which address others see.</p>
    </div>
  </div>
</template>

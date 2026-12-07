<script setup lang="ts">
import { useI18n } from '~/composables/use_i18n'
import ClientOnly from '~/components/ui/client_only.vue'
import Icon from '~/components/ui/icon.vue'
import { useZineToast, type ZineToastAction } from '~/composables/use_zine_toast'

const { toasts, remove } = useZineToast()
const { t } = useI18n()

function runAction(toastId: number, action: ZineToastAction) {
  action.onClick()
  remove(toastId)
}
</script>

<template>
  <ClientOnly>
    <Teleport v-if="toasts.length > 0" to="body">
      <div class="zine-toaster" aria-live="polite">
        <div
          v-for="item in toasts"
          :key="item.id"
          class="zine-toast ed-light"
          :class="{ 'is-error': item.color === 'error' }"
          :role="item.color === 'error' ? 'alert' : 'status'"
        >
          <div class="zine-toast-body">
            <p class="zine-toast-title">{{ item.title }}</p>
            <p v-if="item.description" class="zine-toast-desc">{{ item.description }}</p>
            <div v-if="item.actions?.length" class="zine-toast-actions">
              <button
                v-for="action in item.actions"
                :key="action.label"
                type="button"
                class="zine-toast-action"
                @click="runAction(item.id, action)"
              >
                <Icon v-if="action.icon" :name="action.icon" aria-hidden="true" />
                <span>{{ action.label }}</span>
              </button>
            </div>
          </div>
          <button
            type="button"
            class="zine-toast-close"
            :aria-label="t('editor.ready.close')"
            @click="remove(item.id)"
          >
            <Icon name="i-lucide-x" aria-hidden="true" />
          </button>
        </div>
      </div>
    </Teleport>
  </ClientOnly>
</template>

<style scoped>
.zine-toaster {
  position: fixed;
  right: 12px;
  bottom: 20px;
  z-index: 70;
  display: flex;
  width: min(296px, calc(100vw - 24px));
  flex-direction: column;
  gap: 12px;
  font-family: var(--font-body);
}

.zine-toast {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px;
  border: 2px solid var(--ink-dark);
  background: var(--ink);
  box-shadow: 6px 6px 0 var(--orange);
  color: var(--ink-dark);
}

.zine-toast.is-error {
  border-color: var(--orange);
  background: var(--ink-dark);
  box-shadow: 6px 6px 0 var(--acid);
  color: var(--ink);
}

.zine-toast.is-error .zine-toast-title,
.zine-toast.is-error .zine-toast-close:hover {
  color: var(--ink);
}

.zine-toast.is-error .zine-toast-desc,
.zine-toast.is-error .zine-toast-close {
  color: var(--muted);
}

.zine-toast-body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
}

.zine-toast-title {
  margin: 0;
  color: var(--ink-dark);
  font-size: 15px;
  font-weight: 700;
  line-height: 19px;
}

.zine-toast-desc {
  margin: 10px 0 0;
  color: var(--text-dark);
  font-size: 13px;
  line-height: 1.4;
}

.zine-toast-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.zine-toast-action {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border: 1px solid var(--ink-dark);
  background: transparent;
  color: var(--ink-dark);
  font-size: 13px;
  font-weight: 600;
  line-height: 16px;
  cursor: pointer;
}

.zine-toast-action:hover {
  background: var(--ink-dark);
  color: var(--ink);
}

.zine-toast-action .iconify {
  width: 14px;
  height: 14px;
}

.zine-toast-close {
  display: grid;
  flex: none;
  width: 24px;
  height: 24px;
  margin: -4px -4px 0 0;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--text-dark);
  cursor: pointer;
}

.zine-toast-close:hover {
  color: var(--ink-dark);
}

.zine-toast-close .iconify {
  width: 16px;
  height: 16px;
}
</style>

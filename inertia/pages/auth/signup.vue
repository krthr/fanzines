<script setup lang="ts">
import FanzinesLayout from '~/layouts/fanzines.vue'
import AuthCard from '~/components/auth/auth_card.vue'

defineOptions({ layout: FanzinesLayout })

defineProps<{
  lastLoginMethod?: string
}>()
</script>

<template>
  <AuthCard mode="signup" :last-login-method="lastLoginMethod" />
</template>

<script setup lang="ts">
import EnvironmentCard from "@/components/EnvironmentCard.vue";
import { useTld } from "@/composables/useTld";

/** The only step that needs the administrator password, and why. */
const tld = useTld();
</script>

<template>
  <section>
    <h2 class="font-display text-[26px] font-bold leading-tight tracking-tight">Trusted HTTPS, clean addresses</h2>
    <p class="mt-2 text-sm text-muted-foreground">
      This is the one time Cipi needs your password: to let the browser trust its certificates, to send .{{ tld }}
      addresses to this computer, and to drop the port number from them. You can undo each one at any time in Doctor.
    </p>
    <div class="mt-6"><EnvironmentCard /></div>
  </section>
</template>

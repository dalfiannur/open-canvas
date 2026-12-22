// Attaches a virtual keyboard to the compositor's seat and keeps it until killed.
//
// A headless sway has no input devices, so its seat has no keyboard capability, never sends
// wl_keyboard.enter, and no toplevel is ever the active window: GTK and WebKit then never deliver
// `focus` events, which is how a WebDriver click activates a Reka tab. A keyboard on the seat gives
// the focused toplevel keyboard focus. Prints `ready` to standard output once the keymap is set.
#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
#include <wayland-client.h>
#include <xkbcommon/xkbcommon.h>

#include "virtual-keyboard-unstable-v1-client-protocol.h"

static struct wl_seat *seat;
static struct zwp_virtual_keyboard_manager_v1 *manager;

static void on_global(void *data, struct wl_registry *registry, uint32_t name, const char *interface, uint32_t version) {
  if (strcmp(interface, wl_seat_interface.name) == 0 && !seat) {
    seat = wl_registry_bind(registry, name, &wl_seat_interface, 1);
  } else if (strcmp(interface, zwp_virtual_keyboard_manager_v1_interface.name) == 0) {
    manager = wl_registry_bind(registry, name, &zwp_virtual_keyboard_manager_v1_interface, 1);
  }
}

static void on_global_remove(void *data, struct wl_registry *registry, uint32_t name) {}

static const struct wl_registry_listener registry_listener = {on_global, on_global_remove};

static int fail(const char *message) {
  fprintf(stderr, "keyboard: %s\n", message);
  return 1;
}

int main(void) {
  struct wl_display *display = wl_display_connect(NULL);
  if (!display) return fail("cannot connect to the Wayland display");

  struct wl_registry *registry = wl_display_get_registry(display);
  wl_registry_add_listener(registry, &registry_listener, NULL);
  wl_display_roundtrip(display);
  if (!seat || !manager) return fail("the compositor offers no seat or virtual keyboard manager");

  struct zwp_virtual_keyboard_v1 *keyboard =
      zwp_virtual_keyboard_manager_v1_create_virtual_keyboard(manager, seat);

  struct xkb_context *context = xkb_context_new(XKB_CONTEXT_NO_FLAGS);
  struct xkb_keymap *keymap = context ? xkb_keymap_new_from_names(context, NULL, XKB_KEYMAP_COMPILE_NO_FLAGS) : NULL;
  char *text = keymap ? xkb_keymap_get_as_string(keymap, XKB_KEYMAP_FORMAT_TEXT_V1) : NULL;
  if (!text) return fail("cannot compile the default keymap");

  size_t size = strlen(text) + 1;
  int fd = memfd_create("keymap", 0);
  if (fd < 0 || ftruncate(fd, (off_t)size) != 0) return fail("cannot allocate the keymap");
  void *mapped = mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  if (mapped == MAP_FAILED) return fail("cannot map the keymap");
  memcpy(mapped, text, size);
  zwp_virtual_keyboard_v1_keymap(keyboard, WL_KEYBOARD_KEYMAP_FORMAT_XKB_V1, fd, (uint32_t)size);
  wl_display_roundtrip(display);

  printf("ready\n");
  fflush(stdout);
  while (wl_display_dispatch(display) != -1) {
  }
  return 0;
}

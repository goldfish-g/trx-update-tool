-- The scene on the oil rig: Lara starts in her usual clothes and puts on the
-- diving suit with the animation the original program changed them at.
local suit_change_anim = 7
local changed = false

trx.events.on_game_start(function()
  if trx.lara.outfit == "level_default" then
    trx.lara.outfit = "tr2_classic"
  end
end)

trx.events.after_control(function()
  local lara_item = trx.lara.item
  if changed or lara_item == nil or lara_item.anim_num < suit_change_anim then
    return
  end
  trx.lara.outfit = "tr2_diving_suit"
  changed = true
end)

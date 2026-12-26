-- The scene among the crates: at this frame the original program puts a drink
-- can into Lara's hand, the right hand of the scene's pistols. TRX's setup of
-- the scene leaves that out, as TRX has a can among the extras of its outfits.
local drink_frame_num = 737
local changed = false

trx.events.after_control(function()
  local lara_item = trx.lara.item
  if changed or lara_item == nil or lara_item.frame_num < drink_frame_num then
    return
  end
  local hand = trx.lara.Mesh.HAND_R
  trx.lara.set_mesh(hand, trx.catalog.objects.lara_pistols, hand)
  changed = true
end)

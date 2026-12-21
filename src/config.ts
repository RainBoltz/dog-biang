// 所有可調數值。public/params.json 會在執行時覆蓋這裡的預設值，不用重新建置。

export interface Params {
  joystick_deadzone_ratio: number;
  look_sensitivity_x_deg_per_px: number;
  look_sensitivity_y_deg_per_px: number;
  pitch_limit_deg: number;
  player_speed_mps: number;
  shout_double_min_gap_s: number;
  shout_double_max_gap_s: number;
  shout_cooldown_s: number;
  backup_fire_button: boolean;
  hit_distance_m: number;
  dog_count: number;
  fake_count: number;
  idle_action_interval_s: [number, number];
  dog_fov_deg: number;
  dog_sight_m: number;
  dog_hear_m: number;
  dog_flee_speed_mps: number;
  dog_flee_stamina_s: number;
  dog_pant_rest_s: number;
  dog_return_after_lost_s: number;
  fake_creep_away_distance_m: number;
  fake_creep_away_back_turned_s: number;
  fake_peek_interval_s: [number, number];
  fake_peek_regardless_of_distance?: boolean;
  match_length_s: number;
  score_per_ko: number;
  score_miss_penalty: number;
  score_time_bonus_per_s: number;
  calibration_shouts: number;
  witness_fov_deg: number;
  witness_distance_m: number;
  panic_duration_s: number;
  max_same_role_per_match?: number;
  fake_creep_settle_timeout_s: number;
  /** 裝昏迷的狗倒下後至少躺這麼久才會爬走。0＝原本的行為（條件成立就立刻爬走）。 */
  fake_min_down_s: number;
  /** 待定的玩法：狗看到玩家就逃。預設 false＝只有看到同伴倒下才逃。 */
  dog_flee_on_sight: boolean;
  /** 準心射擊：準心離狗的身體多遠以內算打中（公尺）。 */
  aim_radius_m: number;
  /** 瞄準輔助：準心偏幾度以內也算打中（狗離得遠時比較好瞄）。0＝不輔助。 */
  aim_assist_deg: number;
  /** 畫面上的手指槍。 */
  hand: boolean;
  /** 狗頭上的提示符號（驚嚇、喘氣、昏迷星星…）。聲音線索都要有畫面提示。 */
  emotes: boolean;
  /** 喊中時的畫面衝擊波與分數跳字。 */
  hit_effects: boolean;
}

export const DEFAULT_PARAMS: Params = {
  joystick_deadzone_ratio: 0.15,
  look_sensitivity_x_deg_per_px: 0.25,
  look_sensitivity_y_deg_per_px: 0.2,
  pitch_limit_deg: 70,
  player_speed_mps: 3.2,
  shout_double_min_gap_s: 0.15,
  shout_double_max_gap_s: 0.8,
  shout_cooldown_s: 0.6,
  backup_fire_button: true,
  hit_distance_m: 12,
  dog_count: 20,
  fake_count: 5,
  idle_action_interval_s: [8, 15],
  dog_fov_deg: 120,
  dog_sight_m: 8,
  dog_hear_m: 4,
  dog_flee_speed_mps: 3.7,
  dog_flee_stamina_s: 4,
  dog_pant_rest_s: 2,
  dog_return_after_lost_s: 3,
  fake_creep_away_distance_m: 6,
  fake_creep_away_back_turned_s: 2,
  fake_peek_interval_s: [3, 6],
  match_length_s: 180,
  score_per_ko: 100,
  score_miss_penalty: 5,
  score_time_bonus_per_s: 2,
  calibration_shouts: 3,
  witness_fov_deg: 120,
  witness_distance_m: 12,
  panic_duration_s: 5,
  max_same_role_per_match: 3,
  fake_creep_settle_timeout_s: 6,
  fake_min_down_s: 1.2,
  dog_flee_on_sight: false,
  aim_radius_m: 0.42,
  aim_assist_deg: 3,
  hand: true,
  emotes: true,
  hit_effects: true,
};

export async function loadParams(): Promise<Params> {
  try {
    const res = await fetch('./params.json', { cache: 'no-store' });
    if (res.ok) return { ...DEFAULT_PARAMS, ...(await res.json()) };
  } catch {
    // 讀不到就用預設值
  }
  return { ...DEFAULT_PARAMS };
}

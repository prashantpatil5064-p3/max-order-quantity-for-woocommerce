<?php
/**
 * Plugin Name:       Max Order Quantity for WooCommerce
 * Plugin URI:        
 * Description:       Set a maximum order quantity per product variation in WooCommerce and turn larger requests into wholesale leads.
 * Version:           1.0.48
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Prashant Patil
 * Author URI:        https://www.linkedin.com/in/prashant-patil-441285128/
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       max-order-quantity-limit
 * Requires Plugins:  woocommerce
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

define( 'WMOQ_VERSION', '1.0.48' );
define( 'WMOQ_PLUGIN_URL', plugin_dir_url( __FILE__ ) );

/**
 * Helper: Get plugin settings (with fallback defaults)
 */
function wmoq_get_setting( $key ) {
    $defaults = array(
        'max_limit'       => defined( 'WMOQ_MAX_QTY_LIMIT' ) ? (int) WMOQ_MAX_QTY_LIMIT : 200,
        'bulk_phone'      => defined( 'WMOQ_BULK_PHONE' ) ? WMOQ_BULK_PHONE : '',
        'unit_label'      => defined( 'WMOQ_QTY_UNIT_LABEL' ) ? WMOQ_QTY_UNIT_LABEL : 'boxes',
        'wholesale_email' => get_option( 'admin_email' ),
    );

    $saved = get_option( 'wmoq_max_qty_settings', array() );
    if ( isset( $saved[ $key ] ) && $saved[ $key ] !== '' ) {
        return $key === 'max_limit' ? max( 1, (int) $saved[ $key ] ) : $saved[ $key ];
    }

    return $defaults[ $key ];
}

/**
 * Helper: Notice text shown when a visitor tries to exceed the limit.
 * Mentions the wholesale phone number only when one has been configured.
 */
function wmoq_get_opportunity_notice_text() {
    $bulk_phone = wmoq_get_setting( 'bulk_phone' );
    if ( '' === trim( (string) $bulk_phone ) ) {
        return esc_html__( 'Thank you! For better pricing on larger orders, please share your email and phone number and we will call you right away.', 'max-order-quantity-limit' );
    }

    $digits_only = preg_replace( '/[^0-9]/', '', $bulk_phone );
    $phone_href  = ( strlen( $digits_only ) === 10 ) ? '1' . $digits_only : preg_replace( '/[^0-9+]/', '', $bulk_phone );
    $phone_link  = '<a href="tel:' . esc_attr( $phone_href ) . '">' . esc_html( $bulk_phone ) . '</a>';

    return sprintf(
        /* translators: %s: clickable wholesale phone number. */
        esc_html__( 'Thank you! For better pricing on larger orders, please contact our wholesale department at %s or share your email and phone number and we will call you right away.', 'max-order-quantity-limit' ),
        $phone_link
    );
}

/**
 * Admin Menus under WooCommerce:
 * 1) WooCommerce -> Max Qty Limit (Clean Settings Page)
 * 2) WooCommerce -> Wholesale Inquiries (Dedicated Lead Management Table with Search, Pagination, CSV Export & Delete)
 */
add_action( 'admin_menu', 'wmoq_register_admin_menu' );
function wmoq_register_admin_menu() {
    add_submenu_page(
        'woocommerce',
        __( 'Max Order Qty Limit', 'max-order-quantity-limit' ),
        __( 'Max Qty Limit', 'max-order-quantity-limit' ),
        'manage_woocommerce',
        'max-order-quantity-limit',
        'wmoq_render_settings_page'
    );

    $inquiries   = get_option( 'wmoq_wholesale_inquiries', array() );
    $lead_count  = is_array( $inquiries ) ? count( $inquiries ) : 0;
    $menu_label  = __( 'Wholesale Inquiries', 'max-order-quantity-limit' );
    if ( $lead_count > 0 ) {
        $menu_label .= ' <span class="awaiting-mod count-' . absint( $lead_count ) . '"><span class="pending-count">' . absint( $lead_count ) . '</span></span>';
    }

    add_submenu_page(
        'woocommerce',
        __( 'Wholesale Inquiries', 'max-order-quantity-limit' ),
        $menu_label,
        'manage_woocommerce',
        'wmoq-wholesale-inquiries',
        'wmoq_render_inquiries_page'
    );
}

add_action( 'admin_init', 'wmoq_register_settings' );
function wmoq_register_settings() {
    register_setting(
        'wmoq_settings_group',
        'wmoq_max_qty_settings',
        array(
            'sanitize_callback' => 'wmoq_sanitize_settings',
        )
    );
}

/**
 * Handle CSV Export & Row Deletion on Wholesale Inquiries Admin Page
 */
add_action( 'admin_init', 'wmoq_handle_inquiries_actions' );
function wmoq_handle_inquiries_actions() {
    if ( ! is_admin() || ! current_user_can( 'manage_woocommerce' ) ) {
        return;
    }

    // Export CSV
    if ( isset( $_GET['page'], $_GET['wmoq_export_csv'] ) && $_GET['page'] === 'wmoq-wholesale-inquiries' ) {
        check_admin_referer( 'wmoq_export_inquiries_csv' );
        $inquiries = get_option( 'wmoq_wholesale_inquiries', array() );
        if ( ! is_array( $inquiries ) ) {
            $inquiries = array();
        }

        nocache_headers();
        header( 'Content-Type: text/csv; charset=utf-8' );
        header( 'Content-Disposition: attachment; filename=wholesale-inquiries-' . gmdate( 'Y-m-d' ) . '.csv' );

        $output = fopen( 'php://output', 'w' );
        fputcsv( $output, array( 'Date', 'Product', 'Product ID', 'Requested Qty', 'Email', 'Phone', 'Page URL' ) );

        foreach ( array_reverse( $inquiries ) as $lead ) {
            fputcsv(
                $output,
                array(
                    $lead['created_at'] ?? '',
                    $lead['product_title'] ?? '',
                    $lead['product_id'] ?? '',
                    $lead['qty'] ?? '',
                    $lead['email'] ?? '',
                    $lead['phone'] ?? '',
                    $lead['page_url'] ?? '',
                )
            );
        }
        fclose( $output );
        exit;
    }

    // Delete single inquiry
    if ( isset( $_GET['page'], $_GET['wmoq_delete_lead'] ) && $_GET['page'] === 'wmoq-wholesale-inquiries' ) {
        $lead_index = absint( $_GET['wmoq_delete_lead'] );
        check_admin_referer( 'wmoq_delete_lead_' . $lead_index );

        $inquiries = get_option( 'wmoq_wholesale_inquiries', array() );
        if ( is_array( $inquiries ) && isset( $inquiries[ $lead_index ] ) ) {
            unset( $inquiries[ $lead_index ] );
            update_option( 'wmoq_wholesale_inquiries', array_values( $inquiries ), false );
        }
        wp_safe_redirect( admin_url( 'admin.php?page=wmoq-wholesale-inquiries&deleted=1' ) );
        exit;
    }

    // Clear all inquiries
    if ( isset( $_POST['wmoq_clear_all_leads'] ) ) {
        check_admin_referer( 'wmoq_clear_all_leads_action' );
        update_option( 'wmoq_wholesale_inquiries', array(), false );
        wp_safe_redirect( admin_url( 'admin.php?page=wmoq-wholesale-inquiries&cleared=1' ) );
        exit;
    }
}

function wmoq_sanitize_settings( $input ) {
    return array(
        'max_limit'       => isset( $input['max_limit'] ) ? max( 1, absint( $input['max_limit'] ) ) : 200,
        'bulk_phone'      => isset( $input['bulk_phone'] ) ? sanitize_text_field( $input['bulk_phone'] ) : '',
        'unit_label'      => isset( $input['unit_label'] ) ? sanitize_text_field( $input['unit_label'] ) : 'boxes',
        'wholesale_email' => isset( $input['wholesale_email'] ) && is_email( $input['wholesale_email'] ) ? sanitize_email( $input['wholesale_email'] ) : get_option( 'admin_email' ),
    );
}

function wmoq_render_settings_page() {
    if ( ! current_user_can( 'manage_woocommerce' ) ) {
        return;
    }
    $max_limit       = wmoq_get_setting( 'max_limit' );
    $bulk_phone      = wmoq_get_setting( 'bulk_phone' );
    $unit_label      = wmoq_get_setting( 'unit_label' );
    $wholesale_email = wmoq_get_setting( 'wholesale_email' );
    $inquiries       = get_option( 'wmoq_wholesale_inquiries', array() );
    $lead_count      = is_array( $inquiries ) ? count( $inquiries ) : 0;
    ?>
    <div class="wrap">
        <h1><?php esc_html_e( 'Maximum Order Quantity Limit Settings', 'max-order-quantity-limit' ); ?></h1>
        <p>
            <?php esc_html_e( 'Configure the per-variation / expiration quantity limit and wholesale lead-capture details for this site.', 'max-order-quantity-limit' ); ?>
            <a href="<?php echo esc_url( admin_url( 'admin.php?page=wmoq-wholesale-inquiries' ) ); ?>" class="button button-secondary" style="margin-left: 10px;">
                <?php
                printf(
                    /* translators: %d: number of wholesale inquiries */
                    esc_html__( 'View Wholesale Inquiries (%d)', 'max-order-quantity-limit' ),
                    $lead_count
                );
                ?>
            </a>
        </p>
        <form method="post" action="options.php">
            <?php settings_fields( 'wmoq_settings_group' ); ?>
            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row">
                        <label for="wmoq_max_limit"><?php esc_html_e( 'Maximum Quantity Per Option', 'max-order-quantity-limit' ); ?></label>
                    </th>
                    <td>
                        <input name="wmoq_max_qty_settings[max_limit]" type="number" id="wmoq_max_limit" min="1" step="1" value="<?php echo esc_attr( $max_limit ); ?>" class="regular-text" />
                        <p class="description"><?php esc_html_e( 'Default: 200. Applies independently to each variation / expiration row.', 'max-order-quantity-limit' ); ?></p>
                    </td>
                </tr>
                <tr>
                    <th scope="row">
                        <label for="wmoq_bulk_phone"><?php esc_html_e( 'Wholesale Department Phone', 'max-order-quantity-limit' ); ?></label>
                    </th>
                    <td>
                        <input name="wmoq_max_qty_settings[bulk_phone]" type="text" id="wmoq_bulk_phone" value="<?php echo esc_attr( $bulk_phone ); ?>" class="regular-text" />
                        <p class="description"><?php esc_html_e( 'Displayed as a clickable tel: link in the wholesale opportunity message (e.g., (205)555-1234 ). Leave blank to auto-match your site header phone.', 'max-order-quantity-limit' ); ?></p>
                    </td>
                </tr>
                <tr>
                    <th scope="row">
                        <label for="wmoq_wholesale_email"><?php esc_html_e( 'Wholesale Notification Email', 'max-order-quantity-limit' ); ?></label>
                    </th>
                    <td>
                        <input name="wmoq_max_qty_settings[wholesale_email]" type="email" id="wmoq_wholesale_email" value="<?php echo esc_attr( $wholesale_email ); ?>" class="regular-text" />
                        <p class="description"><?php esc_html_e( 'Email address where instant wholesale callback leads (email & phone) are delivered.', 'max-order-quantity-limit' ); ?></p>
                    </td>
                </tr>
                <tr>
                    <th scope="row">
                        <label for="wmoq_unit_label"><?php esc_html_e( 'Quantity Unit Label', 'max-order-quantity-limit' ); ?></label>
                    </th>
                    <td>
                        <input name="wmoq_max_qty_settings[unit_label]" type="text" id="wmoq_unit_label" value="<?php echo esc_attr( $unit_label ); ?>" class="regular-text" />
                        <p class="description"><?php esc_html_e( 'Plural unit label shown in messages (e.g., boxes, units, packs).', 'max-order-quantity-limit' ); ?></p>
                    </td>
                </tr>
            </table>
            <?php submit_button(); ?>
        </form>
    </div>
    <?php
}

function wmoq_render_inquiries_page() {
    if ( ! current_user_can( 'manage_woocommerce' ) ) {
        return;
    }

    $raw_inquiries = get_option( 'wmoq_wholesale_inquiries', array() );
    if ( ! is_array( $raw_inquiries ) ) {
        $raw_inquiries = array();
    }

    // Preserve original array index so delete links target the exact entry
    $indexed = array();
    foreach ( $raw_inquiries as $idx => $item ) {
        $item['_orig_index'] = $idx;
        $indexed[]           = $item;
    }
    $indexed = array_reverse( $indexed );

    $search = isset( $_GET['s'] ) ? sanitize_text_field( wp_unslash( $_GET['s'] ) ) : '';
    if ( $search !== '' ) {
        $needle  = strtolower( $search );
        $indexed = array_values(
            array_filter(
                $indexed,
                function ( $lead ) use ( $needle ) {
                    $haystack = strtolower(
                        ( $lead['product_title'] ?? '' ) . ' ' .
                        ( $lead['email'] ?? '' ) . ' ' .
                        ( $lead['phone'] ?? '' ) . ' ' .
                        ( $lead['created_at'] ?? '' )
                    );
                    return strpos( $haystack, $needle ) !== false;
                }
            )
        );
    }

    $per_page    = 20;
    $total_items = count( $indexed );
    $total_pages = max( 1, (int) ceil( $total_items / $per_page ) );
    $paged       = isset( $_GET['paged'] ) ? max( 1, min( $total_pages, absint( $_GET['paged'] ) ) ) : 1;
    $offset      = ( $paged - 1 ) * $per_page;
    $page_items  = array_slice( $indexed, $offset, $per_page );

    $export_url = wp_nonce_url(
        admin_url( 'admin.php?page=wmoq-wholesale-inquiries&wmoq_export_csv=1' ),
        'wmoq_export_inquiries_csv'
    );
    ?>
    <div class="wrap">
        <h1 class="wp-heading-inline"><?php esc_html_e( 'Wholesale Lead Inquiries', 'max-order-quantity-limit' ); ?></h1>
        <a href="<?php echo esc_url( $export_url ); ?>" class="page-title-action"><?php esc_html_e( 'Export CSV', 'max-order-quantity-limit' ); ?></a>
        <a href="<?php echo esc_url( admin_url( 'admin.php?page=max-order-quantity-limit' ) ); ?>" class="page-title-action"><?php esc_html_e( 'Qty Limit Settings', 'max-order-quantity-limit' ); ?></a>
        <hr class="wp-header-end" />

        <?php if ( isset( $_GET['deleted'] ) ) : ?>
            <div class="notice notice-success is-dismissible"><p><?php esc_html_e( 'Inquiry deleted.', 'max-order-quantity-limit' ); ?></p></div>
        <?php endif; ?>
        <?php if ( isset( $_GET['cleared'] ) ) : ?>
            <div class="notice notice-success is-dismissible"><p><?php esc_html_e( 'All inquiries cleared.', 'max-order-quantity-limit' ); ?></p></div>
        <?php endif; ?>

        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin: 14px 0;">
            <form method="get" action="<?php echo esc_url( admin_url( 'admin.php' ) ); ?>" style="display:flex; gap:6px; align-items:center;">
                <input type="hidden" name="page" value="wmoq-wholesale-inquiries" />
                <input type="search" name="s" value="<?php echo esc_attr( $search ); ?>" placeholder="<?php esc_attr_e( 'Search product, email, phone...', 'max-order-quantity-limit' ); ?>" class="regular-text" />
                <button type="submit" class="button"><?php esc_html_e( 'Search', 'max-order-quantity-limit' ); ?></button>
                <?php if ( $search !== '' ) : ?>
                    <a href="<?php echo esc_url( admin_url( 'admin.php?page=wmoq-wholesale-inquiries' ) ); ?>" class="button button-link"><?php esc_html_e( 'Reset', 'max-order-quantity-limit' ); ?></a>
                <?php endif; ?>
            </form>

            <?php if ( ! empty( $raw_inquiries ) ) : ?>
                <form method="post" onsubmit="return confirm('Are you sure you want to delete all wholesale inquiries?');">
                    <?php wp_nonce_field( 'wmoq_clear_all_leads_action' ); ?>
                    <button type="submit" name="wmoq_clear_all_leads" value="1" class="button button-link-delete"><?php esc_html_e( 'Clear All Inquiries', 'max-order-quantity-limit' ); ?></button>
                </form>
            <?php endif; ?>
        </div>

        <table class="wp-list-table widefat fixed striped">
            <thead>
                <tr>
                    <th style="width: 16%;"><?php esc_html_e( 'Date', 'max-order-quantity-limit' ); ?></th>
                    <th style="width: 26%;"><?php esc_html_e( 'Product', 'max-order-quantity-limit' ); ?></th>
                    <th style="width: 12%;"><?php esc_html_e( 'Requested Qty', 'max-order-quantity-limit' ); ?></th>
                    <th style="width: 22%;"><?php esc_html_e( 'Email', 'max-order-quantity-limit' ); ?></th>
                    <th style="width: 16%;"><?php esc_html_e( 'Phone', 'max-order-quantity-limit' ); ?></th>
                    <th style="width: 8%;"><?php esc_html_e( 'Action', 'max-order-quantity-limit' ); ?></th>
                </tr>
            </thead>
            <tbody>
                <?php if ( empty( $page_items ) ) : ?>
                    <tr>
                        <td colspan="6"><?php esc_html_e( 'No wholesale inquiries found.', 'max-order-quantity-limit' ); ?></td>
                    </tr>
                <?php else : ?>
                    <?php foreach ( $page_items as $lead ) : ?>
                        <?php
                        $orig_idx   = (int) $lead['_orig_index'];
                        $email      = $lead['email'] ?? '';
                        $phone      = $lead['phone'] ?? '';
                        $phone_href = preg_replace( '/[^0-9+]/', '', $phone );
                        $del_url    = wp_nonce_url(
                            admin_url( 'admin.php?page=wmoq-wholesale-inquiries&wmoq_delete_lead=' . $orig_idx ),
                            'wmoq_delete_lead_' . $orig_idx
                        );
                        ?>
                        <tr>
                            <td><?php echo esc_html( $lead['created_at'] ?? '' ); ?></td>
                            <td>
                                <?php if ( ! empty( $lead['page_url'] ) ) : ?>
                                    <a href="<?php echo esc_url( $lead['page_url'] ); ?>" target="_blank" rel="noopener noreferrer">
                                        <?php echo esc_html( $lead['product_title'] ?? '' ); ?>
                                    </a>
                                <?php else : ?>
                                    <?php echo esc_html( $lead['product_title'] ?? '' ); ?>
                                <?php endif; ?>
                            </td>
                            <td><strong><?php echo esc_html( $lead['qty'] ?? '' ); ?></strong></td>
                            <td>
                                <?php if ( $email !== '' ) : ?>
                                    <a href="mailto:<?php echo esc_attr( $email ); ?>"><?php echo esc_html( $email ); ?></a>
                                <?php else : ?>
                                    —
                                <?php endif; ?>
                            </td>
                            <td>
                                <?php if ( $phone !== '' ) : ?>
                                    <a href="tel:<?php echo esc_attr( $phone_href ); ?>"><?php echo esc_html( $phone ); ?></a>
                                <?php else : ?>
                                    —
                                <?php endif; ?>
                            </td>
                            <td>
                                <a href="<?php echo esc_url( $del_url ); ?>" class="submitdelete" style="color:#b32d2e;" onclick="return confirm('<?php echo esc_js( __( 'Delete this inquiry?', 'max-order-quantity-limit' ) ); ?>');">
                                    <?php esc_html_e( 'Delete', 'max-order-quantity-limit' ); ?>
                                </a>
                            </td>
                        </tr>
                    <?php endforeach; ?>
                <?php endif; ?>
            </tbody>
        </table>

        <?php if ( $total_pages > 1 ) : ?>
            <div class="tablenav bottom">
                <div class="tablenav-pages">
                    <span class="displaying-num">
                        <?php
                        printf(
                            /* translators: %d: total number of inquiries */
                            esc_html__( '%d items', 'max-order-quantity-limit' ),
                            $total_items
                        );
                        ?>
                    </span>
                    <?php
                    echo wp_kses_post(
                        paginate_links(
                            array(
                                'base'      => add_query_arg( 'paged', '%#%' ),
                                'format'    => '',
                                'prev_text' => '&laquo;',
                                'next_text' => '&raquo;',
                                'total'     => $total_pages,
                                'current'   => $paged,
                            )
                        )
                    );
                    ?>
                </div>
            </div>
        <?php endif; ?>
    </div>
    <?php
}

/**
 * 1. Set HTML input maximum value & whole-number step
 */
add_filter( 'woocommerce_quantity_input_args', 'wmoq_set_max_quantity_input_limit', 999, 2 );
function wmoq_set_max_quantity_input_limit( $args, $product ) {
    $args['max_value'] = '';
    $args['step']      = 1;
    return $args;
}

/**
 * 1b. Leave variation JSON max_qty uncapped on the input so WooCommerce's variation JS never silently clamps typed >200 quantities back to 200 on variation switch
 */
add_filter( 'woocommerce_available_variation', 'wmoq_enforce_variation_max_qty_data', 999, 3 );
function wmoq_enforce_variation_max_qty_data( $variation_data, $product, $variation ) {
    $variation_data['max_qty'] = '';
    return $variation_data;
}

/**
 * 1c. Force WooCommerce stock/cart quantity sanitizer to whole integers
 */
add_filter( 'woocommerce_stock_amount', 'wmoq_force_integer_quantity', 999 );
function wmoq_force_integer_quantity( $qty ) {
    return max( 0, (int) floor( (float) $qty ) );
}

/**
 * 2. Helper: Get total quantity of a SPECIFIC variation (or simple product) currently in the cart
 */
if ( ! function_exists( 'wmoq_get_variation_cart_qty' ) ) {
    function wmoq_get_variation_cart_qty( $product_id, $variation_id = 0, $exclude_cart_item_key = '' ) {
        $cart_qty     = 0;
        $variation_id = (int) $variation_id;
        $product_id   = (int) $product_id;

        if ( function_exists( 'WC' ) && WC()->cart ) {
            foreach ( WC()->cart->get_cart() as $key => $cart_item ) {
                if ( $key === $exclude_cart_item_key ) {
                    continue;
                }

                if ( $variation_id > 0 ) {
                    if ( isset( $cart_item['variation_id'] ) && (int) $cart_item['variation_id'] === $variation_id ) {
                        $cart_qty += (int) $cart_item['quantity'];
                    }
                } else {
                    if ( isset( $cart_item['product_id'] ) && (int) $cart_item['product_id'] === $product_id && empty( $cart_item['variation_id'] ) ) {
                        $cart_qty += (int) $cart_item['quantity'];
                    }
                }
            }
        }
        return $cart_qty;
    }
}

/**
 * 3. Helper: Build a detailed map of cart quantities scoped STRICTLY per product + variation
 */
if ( ! function_exists( 'wmoq_get_cart_variation_map' ) ) {
    function wmoq_get_cart_variation_map() {
        $by_id         = array();
        $by_prod       = array();
        $by_prod_label = array();

        if ( function_exists( 'WC' ) && WC()->cart ) {
            foreach ( WC()->cart->get_cart() as $cart_item ) {
                $var_id  = ! empty( $cart_item['variation_id'] ) ? (int) $cart_item['variation_id'] : 0;
                $prod_id = ! empty( $cart_item['product_id'] ) ? (int) $cart_item['product_id'] : 0;
                $qty     = (int) $cart_item['quantity'];

                if ( $var_id > 0 ) {
                    $k = (string) $var_id;
                    $by_id[ $k ] = isset( $by_id[ $k ] ) ? ( $by_id[ $k ] + $qty ) : $qty;
                } elseif ( $prod_id > 0 ) {
                    $k = (string) $prod_id;
                    $by_id[ $k ] = isset( $by_id[ $k ] ) ? ( $by_id[ $k ] + $qty ) : $qty;
                }

                if ( $prod_id > 0 ) {
                    $pk = (string) $prod_id;
                    $by_prod[ $pk ] = isset( $by_prod[ $pk ] ) ? ( $by_prod[ $pk ] + $qty ) : $qty;

                    if ( ! isset( $by_prod_label[ $pk ] ) ) {
                        $by_prod_label[ $pk ] = array();
                    }

                    $labels = array();
                    if ( ! empty( $cart_item['variation'] ) && is_array( $cart_item['variation'] ) ) {
                        foreach ( $cart_item['variation'] as $attr_val ) {
                            if ( is_scalar( $attr_val ) && trim( (string) $attr_val ) !== '' ) {
                                $labels[] = strtolower( trim( (string) $attr_val ) );
                            }
                        }
                    }
                    if ( ! empty( $cart_item['data'] ) && is_object( $cart_item['data'] ) && method_exists( $cart_item['data'], 'get_name' ) ) {
                        $labels[] = strtolower( trim( wp_strip_all_tags( $cart_item['data']->get_name() ) ) );
                    }
                    foreach ( $labels as $lbl ) {
                        if ( $lbl !== '' ) {
                            $by_prod_label[ $pk ][ $lbl ] = isset( $by_prod_label[ $pk ][ $lbl ] ) ? ( $by_prod_label[ $pk ][ $lbl ] + $qty ) : $qty;
                        }
                    }
                }
            }
        }

        return array(
            'by_id'         => $by_id,
            'by_prod'       => $by_prod,
            'by_prod_label' => $by_prod_label,
        );
    }
}

/**
 * 4. Keep WooCommerce AJAX fragments strictly standard HTML-only (live cart map is fetched via wmoq_get_cart_qty_map)
 */

/**
 * 5. Block Standard Add to Cart if qty <= 0, decimal, or if that specific variation exceeds limit
 */
add_filter( 'woocommerce_add_to_cart_validation', 'wmoq_validate_add_to_cart_quantity', 999, 5 );
function wmoq_validate_add_to_cart_quantity( $passed, $product_id, $quantity, $variation_id = 0, $variations = array() ) {
    if ( isset( $_REQUEST['quantity'] ) && is_scalar( $_REQUEST['quantity'] ) ) {
        $raw_req = trim( (string) wp_unslash( $_REQUEST['quantity'] ) );
        if ( $raw_req !== '' && preg_match( '/[.,]/', $raw_req ) ) {
            wc_add_notice( __( 'Please enter a whole number quantity (decimals are not allowed).', 'max-order-quantity-limit' ), 'notice' );
            return false;
        }
    }

    if ( (int) $quantity <= 0 ) {
        wc_add_notice( __( 'Please enter a quantity of at least 1.', 'max-order-quantity-limit' ), 'notice' );
        return false;
    }

    $max_limit = wmoq_get_setting( 'max_limit' );
    $cart_qty  = wmoq_get_variation_cart_qty( $product_id, $variation_id );

    if ( ( $cart_qty + (int) $quantity ) > $max_limit ) {

        wc_add_notice(
            wmoq_get_opportunity_notice_text(),
            'notice'
        );
        return false;
    }

    return $passed;
}

/**
 * 6. Hard-stop Custom AJAX Add-to-Cart (First add)
 */
add_action( 'woocommerce_add_to_cart', 'wmoq_enforce_limit_after_ajax_add', 999, 6 );
function wmoq_enforce_limit_after_ajax_add( $cart_item_key, $product_id, $quantity, $variation_id, $variation, $cart_item_data ) {
    if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
        return;
    }

    $max_limit = wmoq_get_setting( 'max_limit' );
    $total_qty = wmoq_get_variation_cart_qty( $product_id, $variation_id );

    if ( $total_qty > $max_limit ) {
        $other_qty = wmoq_get_variation_cart_qty( $product_id, $variation_id, $cart_item_key );

        // D-01: Never partially top-up to 200; revert back to prior cart quantity so the wholesale lead prompt triggers
        if ( $other_qty > 0 ) {
            WC()->cart->set_quantity( $cart_item_key, $other_qty, false );
        } else {
            WC()->cart->remove_cart_item( $cart_item_key );
        }
        wc_add_notice(
            wmoq_get_opportunity_notice_text(),
            'error'
        );
    }
}

/**
 * 7. Catch Repeat Add-to-Cart when WooCommerce merges into an existing cart item
 */
add_action( 'woocommerce_after_cart_item_quantity_update', 'wmoq_clamp_existing_cart_item_qty', 999, 4 );
function wmoq_clamp_existing_cart_item_qty( $cart_item_key, $quantity, $old_quantity, $cart ) {
    $max_limit = wmoq_get_setting( 'max_limit' );

    if ( (int) $quantity > $max_limit ) {
        remove_action( 'woocommerce_after_cart_item_quantity_update', 'wmoq_clamp_existing_cart_item_qty', 999 );
        $safe_qty = ( (int) $old_quantity > 0 && (int) $old_quantity <= $max_limit ) ? (int) $old_quantity : $max_limit;
        $cart->set_quantity( $cart_item_key, $safe_qty, false );
        add_action( 'woocommerce_after_cart_item_quantity_update', 'wmoq_clamp_existing_cart_item_qty', 999, 4 );
    }
}

/**
 * 8. Final Safety Net: Clamp any cart item exceeding limit or containing decimals before totals are calculated
 */
add_action( 'woocommerce_before_calculate_totals', 'wmoq_hard_cap_cart_quantities', 10, 1 );
function wmoq_hard_cap_cart_quantities( $cart ) {
    if ( is_admin() && ! defined( 'DOING_AJAX' ) ) {
        return;
    }

    $max_limit = wmoq_get_setting( 'max_limit' );

    foreach ( $cart->get_cart() as $cart_item_key => $cart_item ) {
        $raw_qty = $cart_item['quantity'];
        $int_qty = (int) floor( (float) $raw_qty );

        if ( $int_qty > $max_limit ) {
            $cart->set_quantity( $cart_item_key, $max_limit, false );
        } elseif ( (float) $raw_qty !== (float) $int_qty ) {
            if ( $int_qty > 0 ) {
                $cart->set_quantity( $cart_item_key, $int_qty, false );
            } else {
                $cart->remove_cart_item( $cart_item_key );
            }
        }
    }
}

/**
 * 9. Block Cart Updates if decimal or if that specific variation exceeds limit
 */
add_filter( 'woocommerce_update_cart_validation', 'wmoq_validate_cart_update_quantity', 999, 4 );
function wmoq_validate_cart_update_quantity( $passed, $cart_item_key, $values, $quantity ) {
    if ( isset( $_POST['cart'][ $cart_item_key ]['qty'] ) ) {
        $raw_posted = trim( (string) wp_unslash( $_POST['cart'][ $cart_item_key ]['qty'] ) );
        if ( $raw_posted !== '' && preg_match( '/[.,]/', $raw_posted ) ) {
            wc_add_notice( __( 'Please enter a whole number quantity (decimals are not allowed).', 'max-order-quantity-limit' ), 'notice' );
            return false;
        }
    }

    $max_limit    = wmoq_get_setting( 'max_limit' );
    $variation_id = isset( $values['variation_id'] ) ? (int) $values['variation_id'] : 0;
    $other_qty    = wmoq_get_variation_cart_qty( $values['product_id'], $variation_id, $cart_item_key );

    if ( ( $other_qty + (int) $quantity ) > $max_limit ) {

        wc_add_notice(
            wmoq_get_opportunity_notice_text(),
            'notice'
        );
        return false;
    }

    return $passed;
}

/**
 * 10. AJAX endpoint to fetch live cart variation quantities (bypasses page caching / bfcache)
 */
add_action( 'wp_ajax_wmoq_get_cart_qty_map', 'wmoq_ajax_get_cart_qty_map' );
add_action( 'wp_ajax_nopriv_wmoq_get_cart_qty_map', 'wmoq_ajax_get_cart_qty_map' );
function wmoq_ajax_get_cart_qty_map() {
    nocache_headers();
    if ( function_exists( 'wc_load_cart' ) && ( ! function_exists( 'WC' ) || ! WC()->cart ) ) {
        wc_load_cart();
    }
    if ( function_exists( 'WC' ) && WC()->cart ) {
        WC()->cart->get_cart();
    }
    $data               = wmoq_get_cart_variation_map();
    $data['lead_nonce'] = wp_create_nonce( 'wmoq_wholesale_lead_nonce' );
    wp_send_json_success( $data );
}

/**
 * 10b. AJAX endpoint to capture wholesale lead (email & phone) immediately
 */
add_action( 'wp_ajax_wmoq_submit_wholesale_lead', 'wmoq_ajax_submit_wholesale_lead' );
add_action( 'wp_ajax_nopriv_wmoq_submit_wholesale_lead', 'wmoq_ajax_submit_wholesale_lead' );
function wmoq_ajax_submit_wholesale_lead() {
    nocache_headers();
    $nonce = isset( $_POST['nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['nonce'] ) ) : '';
    if ( empty( $nonce ) || ! wp_verify_nonce( $nonce, 'wmoq_wholesale_lead_nonce' ) ) {
        wp_send_json_error( array( 'message' => __( 'Invalid or expired security token. Please refresh the page and try again.', 'max-order-quantity-limit' ), 'code' => 'invalid_nonce' ), 403 );
    }

    $email      = isset( $_POST['email'] ) ? sanitize_email( wp_unslash( $_POST['email'] ) ) : '';
    $phone      = isset( $_POST['phone'] ) ? sanitize_text_field( wp_unslash( $_POST['phone'] ) ) : '';
    $raw_qty_str = isset( $_POST['qty'] ) ? preg_replace( '/[^0-9]/', '', (string) wp_unslash( $_POST['qty'] ) ) : '0';
    $raw_qty_str = ltrim( $raw_qty_str, '0' );
    $qty         = ( $raw_qty_str !== '' ) ? $raw_qty_str : '0';
    $product_id  = isset( $_POST['product_id'] ) ? absint( $_POST['product_id'] ) : 0;
    $page_url   = isset( $_POST['page_url'] ) ? esc_url_raw( wp_unslash( $_POST['page_url'] ) ) : '';

    if ( empty( $email ) || ! is_email( $email ) || ! preg_match( '/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/', $email ) ) {
        wp_send_json_error( array( 'message' => __( 'Please enter a valid email address (e.g., name@domain.com).', 'max-order-quantity-limit' ) ) );
    }
    $phone_digits = preg_replace( '/[^0-9]/', '', $phone );
    if ( empty( $phone ) || strlen( $phone_digits ) !== 10 ) {
        wp_send_json_error( array( 'message' => __( 'Please enter a valid 10-digit phone number.', 'max-order-quantity-limit' ) ) );
    }

    $product_title = $product_id ? get_the_title( $product_id ) : __( 'Bulk Order Inquiry', 'max-order-quantity-limit' );

    $leads = get_option( 'wmoq_wholesale_inquiries', array() );
    if ( ! is_array( $leads ) ) {
        $leads = array();
    }
    $leads[] = array(
        'email'         => $email,
        'phone'         => $phone,
        'qty'           => $qty,
        'product_id'    => $product_id,
        'product_title' => $product_title,
        'page_url'      => $page_url,
        'created_at'    => current_time( 'mysql' ),
    );
    // Keep only the most recent 500 inquiries so the option never grows without limit.
    if ( count( $leads ) > 500 ) {
        $leads = array_slice( $leads, -500 );
    }
    update_option( 'wmoq_wholesale_inquiries', array_values( $leads ), false );

    $recipient = wmoq_get_setting( 'wholesale_email' );
    if ( empty( $recipient ) || ! is_email( $recipient ) ) {
        $recipient = get_option( 'admin_email' );
    }

    $subject = sprintf( 'Wholesale Pricing Request (%s %s) - %s', $qty, wmoq_get_setting( 'unit_label' ), $product_title );
    $body    = sprintf(
        "New Wholesale Order Opportunity:\n\nProduct: %s (ID: %d)\nRequested Quantity: %s %s\nCustomer Email: %s\nCustomer Phone: %s\nPage URL: %s\nSubmitted At: %s\n",
        $product_title,
        $product_id,
        $qty,
        wmoq_get_setting( 'unit_label' ),
        $email ? $email : 'Not provided',
        $phone ? $phone : 'Not provided',
        $page_url,
        current_time( 'mysql' )
    );
    wp_mail( $recipient, $subject, $body );

    wp_send_json_success(
        array(
            'message' => __( 'Thank you! Our wholesale department has received your details and will call you right away.', 'max-order-quantity-limit' ),
        )
    );
}

/**
 * 11. Frontend Validation & Wholesale Opportunity Lead Capture across Listing, Product, Cart, and Checkout pages
 */

/**
 * 11. Front-end validation and wholesale lead capture: styles and script are enqueued from /assets.
 */
add_action( 'wp_enqueue_scripts', 'wmoq_enqueue_frontend_assets', 999 );
function wmoq_enqueue_frontend_assets() {
    if ( is_admin() || ! function_exists( 'WC' ) ) {
        return;
    }

    wp_enqueue_style(
        'wmoq-frontend',
        WMOQ_PLUGIN_URL . 'assets/css/wmoq-frontend.css',
        array(),
        WMOQ_VERSION
    );

    wp_enqueue_script(
        'wmoq-frontend',
        WMOQ_PLUGIN_URL . 'assets/js/wmoq-frontend.js',
        array( 'jquery' ),
        WMOQ_VERSION,
        true
    );

    $phone_text   = (string) wmoq_get_setting( 'bulk_phone' );
    $phone_digits = preg_replace( '/[^0-9]/', '', $phone_text );
    $phone_href   = ( strlen( $phone_digits ) === 10 ) ? '1' . $phone_digits : preg_replace( '/[^0-9+]/', '', $phone_text );

    $data = array(
        'maxLimit'       => (int) wmoq_get_setting( 'max_limit' ),
        'phoneText'      => $phone_text,
        'phoneHref'      => $phone_href,
        'unitLabel'      => (string) wmoq_get_setting( 'unit_label' ),
        'cartQtyMap'     => wmoq_get_cart_variation_map(),
        'ajaxUrl'        => admin_url( 'admin-ajax.php' ),
        'leadNonce'      => wp_create_nonce( 'wmoq_wholesale_lead_nonce' ),
        'pageProductId'  => is_product() ? (int) get_queried_object_id() : 0,
        'isProductPage'  => (bool) is_product(),
        'isCartOrCheck'  => ( is_cart() || is_checkout() ),
        'currencySymbol' => function_exists( 'get_woocommerce_currency_symbol' ) ? html_entity_decode( get_woocommerce_currency_symbol() ) : '$',
    );

    wp_add_inline_script( 'wmoq-frontend', 'window.wmoqData = ' . wp_json_encode( $data ) . ';', 'before' );
}

/**
 * 12. Privacy: policy text, personal data exporter and eraser (wholesale leads contain email + phone)
 */
add_action( 'admin_init', 'wmoq_add_privacy_policy_content' );
function wmoq_add_privacy_policy_content() {
    if ( ! function_exists( 'wp_add_privacy_policy_content' ) ) {
        return;
    }

    $content = '<h2>' . esc_html__( 'Wholesale inquiries', 'max-order-quantity-limit' ) . '</h2>'
        . '<p>' . esc_html__( 'When a visitor requests wholesale pricing from the quantity limit notice, we collect their email address, phone number, the requested quantity and the product page they were viewing. This information is stored in the site database and emailed to the store owner so that they can contact the visitor about their request. It is kept until the store owner deletes it.', 'max-order-quantity-limit' ) . '</p>';

    wp_add_privacy_policy_content( 'Max Order Quantity for WooCommerce', wp_kses_post( wpautop( $content, false ) ) );
}

add_filter( 'wp_privacy_personal_data_exporters', 'wmoq_register_privacy_exporter' );
function wmoq_register_privacy_exporter( $exporters ) {
    $exporters['max-order-quantity-limit'] = array(
        'exporter_friendly_name' => __( 'Wholesale Inquiries', 'max-order-quantity-limit' ),
        'callback'               => 'wmoq_privacy_exporter',
    );
    return $exporters;
}

function wmoq_privacy_exporter( $email_address, $page = 1 ) {
    $leads  = get_option( 'wmoq_wholesale_inquiries', array() );
    $export = array();

    if ( is_array( $leads ) ) {
        foreach ( $leads as $index => $lead ) {
            if ( empty( $lead['email'] ) || strtolower( $lead['email'] ) !== strtolower( $email_address ) ) {
                continue;
            }
            $export[] = array(
                'group_id'    => 'wmoq-wholesale-inquiries',
                'group_label' => __( 'Wholesale Inquiries', 'max-order-quantity-limit' ),
                'item_id'     => 'wmoq-lead-' . (int) $index,
                'data'        => array(
                    array( 'name' => __( 'Email', 'max-order-quantity-limit' ), 'value' => $lead['email'] ),
                    array( 'name' => __( 'Phone', 'max-order-quantity-limit' ), 'value' => isset( $lead['phone'] ) ? $lead['phone'] : '' ),
                    array( 'name' => __( 'Requested Qty', 'max-order-quantity-limit' ), 'value' => isset( $lead['qty'] ) ? $lead['qty'] : '' ),
                    array( 'name' => __( 'Product', 'max-order-quantity-limit' ), 'value' => isset( $lead['product_title'] ) ? $lead['product_title'] : '' ),
                    array( 'name' => __( 'Date', 'max-order-quantity-limit' ), 'value' => isset( $lead['created_at'] ) ? $lead['created_at'] : '' ),
                ),
            );
        }
    }

    return array(
        'data' => $export,
        'done' => true,
    );
}

add_filter( 'wp_privacy_personal_data_erasers', 'wmoq_register_privacy_eraser' );
function wmoq_register_privacy_eraser( $erasers ) {
    $erasers['max-order-quantity-limit'] = array(
        'eraser_friendly_name' => __( 'Wholesale Inquiries', 'max-order-quantity-limit' ),
        'callback'             => 'wmoq_privacy_eraser',
    );
    return $erasers;
}

function wmoq_privacy_eraser( $email_address, $page = 1 ) {
    $leads   = get_option( 'wmoq_wholesale_inquiries', array() );
    $removed = 0;

    if ( is_array( $leads ) ) {
        foreach ( $leads as $index => $lead ) {
            if ( ! empty( $lead['email'] ) && strtolower( $lead['email'] ) === strtolower( $email_address ) ) {
                unset( $leads[ $index ] );
                $removed++;
            }
        }
        if ( $removed > 0 ) {
            update_option( 'wmoq_wholesale_inquiries', array_values( $leads ), false );
        }
    }

    return array(
        'items_removed'  => $removed > 0,
        'items_retained' => false,
        'messages'       => array(),
        'done'           => true,
    );
}

<?php
/**
 * Removes plugin data when the plugin is deleted from the WordPress admin.
 *
 * @package max-order-quantity-limit
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
    exit;
}

delete_option( 'wmoq_max_qty_settings' );
delete_option( 'wmoq_wholesale_inquiries' );

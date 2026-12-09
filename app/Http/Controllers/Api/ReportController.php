<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;

class ReportController extends Controller
{
    public function sales()
    {
        $validOrders = Order::where('status', '!=', 'cancelled');

        return response()->json([
            'data' => [
                'total_orders'     => (int) (clone $validOrders)->count(),
                'total_books_sold' => (int) (clone $validOrders)->sum('quantity'),
                'total_revenue'    => (int) (clone $validOrders)->sum('total_price'),
            ],
        ]);
    }
}
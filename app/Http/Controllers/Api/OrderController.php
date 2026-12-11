<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Book;
use App\Models\Order;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class OrderController extends Controller
{
    public function index(Request $request): array
    {
        $user = $request->user();

        // admin melihat semua pesanan, pembeli hanya pesanannya sendiri
        $orders = $user->role === 'admin'
            ? Order::with(['book', 'user:id,name'])->latest()->get()
            : $user->orders()->with('book')->latest()->get();

        return ['data' => $orders];
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'book_id' => 'required|exists:books,id',
            'quantity' => 'required|integer|min:1|max:10',
        ]);

        $order = DB::transaction(function () use ($request, $data): Order {
            $book = Book::query()->lockForUpdate()->findOrFail($data['book_id']);

            if ($book->stock < $data['quantity']) {
                abort(422, 'Stok tidak cukup');
            }

            $book->decrement('stock', $data['quantity']);

            return $request->user()->orders()->create([
                'book_id' => $book->id,
                'quantity' => $data['quantity'],
                'total_price' => $book->price * $data['quantity'],
            ]);
        });

        return response()->json(['data' => $order->load('book')], 201);
    }

    public function show(Request $request, Order $order): array|JsonResponse
    {
        $user = $request->user();

        if ($user->role !== 'admin' && $order->user_id !== $user->id) {
            return response()->json(['message' => 'Bukan pesanan Anda'], 403);
        }

        return ['data' => $order->load('book')];
    }

    public function cancel(Request $request, Order $order): array|JsonResponse
    {
        if ($order->user_id !== $request->user()->id) {
            return response()->json(['message' => 'Bukan pesanan Anda'], 403);
        }

        $cancelTransaction = function () use ($request, $order): Order {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);

            if ($lockedOrder->user_id !== $request->user()->id) {
                abort(403, 'Bukan pesanan Anda');
            }

            if ($lockedOrder->status !== 'pending') {
                abort(409, 'Pesanan tidak bisa dibatalkan');
            }

            $lockedOrder->book()->increment('stock', $lockedOrder->quantity);
            $lockedOrder->update(['status' => 'cancelled']);

            return $lockedOrder->load('book');
        };

        $cancelledOrder = DB::transaction($cancelTransaction);

        return ['data' => $cancelledOrder];
    }

    public function updateStatus(Request $request, Order $order): array|JsonResponse
    {
        $data = $request->validate([
            'status' => 'required|in:pending,paid,shipped,cancelled',
        ]);

        $updateTransaction = function () use ($order, $data): Order {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);

            if ($lockedOrder->status === 'cancelled') {
                abort(409, 'Pesanan yang sudah dibatalkan tidak bisa diubah');
            }

            if ($data['status'] === 'cancelled') {
                $lockedOrder->book()->increment('stock', $lockedOrder->quantity);
            }

            $lockedOrder->update($data);

            return $lockedOrder;
        };

        $updatedOrder = DB::transaction($updateTransaction);

        return ['data' => $updatedOrder];
    }
}

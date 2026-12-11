<?php

namespace Tests\Feature;

use App\Models\Book;
use App\Models\Category;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class OrderControllerTest extends TestCase
{
    use RefreshDatabase;

    public function test_ordering_decrements_stock_and_rejects_insufficient_stock(): void
    {
        $customer = User::factory()->create();
        $book = $this->createBook(1);

        $successResponse = $this->actingAs($customer)->postJson('/api/orders', [
            'book_id' => $book->id,
            'quantity' => 1,
        ]);
        $failureResponse = $this->postJson('/api/orders', [
            'book_id' => $book->id,
            'quantity' => 1,
        ]);

        $successResponse->assertCreated();
        $failureResponse->assertUnprocessable()
            ->assertJsonPath('message', 'Stok tidak cukup');
        $this->assertDatabaseHas('books', ['id' => $book->id, 'stock' => 0]);
        $this->assertDatabaseCount('orders', 1);
    }

    public function test_customer_can_cancel_own_pending_order_and_restore_stock(): void
    {
        $customer = User::factory()->create();
        $book = $this->createBook(3);
        $order = $customer->orders()->create([
            'book_id' => $book->id,
            'quantity' => 2,
            'total_price' => 20000,
        ]);

        $response = $this->actingAs($customer)->postJson('/api/orders/'.$order->id.'/cancel');

        $response->assertOk()->assertJsonPath('data.status', 'cancelled');
        $this->assertDatabaseHas('orders', ['id' => $order->id, 'status' => 'cancelled']);
        $this->assertDatabaseHas('books', ['id' => $book->id, 'stock' => 5]);
    }

    public function test_customer_cannot_cancel_another_users_order(): void
    {
        $owner = User::factory()->create();
        $otherCustomer = User::factory()->create();
        $book = $this->createBook(3);
        $order = $owner->orders()->create([
            'book_id' => $book->id,
            'quantity' => 2,
            'total_price' => 20000,
        ]);

        $this->actingAs($otherCustomer)
            ->postJson('/api/orders/'.$order->id.'/cancel')
            ->assertForbidden();

        $this->assertDatabaseHas('orders', ['id' => $order->id, 'status' => 'pending']);
        $this->assertDatabaseHas('books', ['id' => $book->id, 'stock' => 3]);
    }

    public function test_customer_cannot_cancel_a_non_pending_order(): void
    {
        $customer = User::factory()->create();
        $book = $this->createBook(3);
        $order = $customer->orders()->create([
            'book_id' => $book->id,
            'quantity' => 2,
            'total_price' => 20000,
            'status' => 'shipped',
        ]);

        $this->actingAs($customer)
            ->postJson('/api/orders/'.$order->id.'/cancel')
            ->assertStatus(409)
            ->assertJsonPath('message', 'Pesanan tidak bisa dibatalkan');

        $this->assertDatabaseHas('books', ['id' => $book->id, 'stock' => 3]);
    }

    public function test_admin_cancellation_restores_stock_only_once(): void
    {
        $admin = User::factory()->create();
        $admin->forceFill(['role' => 'admin'])->save();
        $customer = User::factory()->create();
        $book = $this->createBook(3);
        $order = $customer->orders()->create([
            'book_id' => $book->id,
            'quantity' => 2,
            'total_price' => 20000,
        ]);

        $cancelResponse = $this->actingAs($admin)->patchJson('/api/orders/'.$order->id.'/status', [
            'status' => 'cancelled',
        ]);
        $duplicateResponse = $this->patchJson('/api/orders/'.$order->id.'/status', [
            'status' => 'cancelled',
        ]);

        $cancelResponse->assertOk()->assertJsonPath('data.status', 'cancelled');
        $duplicateResponse->assertStatus(409)
            ->assertJsonPath('message', 'Pesanan yang sudah dibatalkan tidak bisa diubah');
        $this->assertDatabaseHas('books', ['id' => $book->id, 'stock' => 5]);
    }

    public function test_order_endpoints_require_authentication(): void
    {
        $this->postJson('/api/orders')->assertUnauthorized();
        $this->postJson('/api/orders/1/cancel')->assertUnauthorized();
    }

    private function createBook(int $stock): Book
    {
        $category = Category::create(['name' => 'Fiksi']);

        return Book::create([
            'category_id' => $category->id,
            'title' => 'Buku Uji',
            'author' => 'Penulis',
            'price' => 10000,
            'stock' => $stock,
        ]);
    }
}

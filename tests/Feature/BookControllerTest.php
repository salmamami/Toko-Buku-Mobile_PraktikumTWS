<?php

namespace Tests\Feature;

use App\Models\Book;
use App\Models\Category;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class BookControllerTest extends TestCase
{
    use RefreshDatabase;

    public function test_search_filters_by_title_or_author_and_category(): void
    {
        $category = Category::create(['name' => 'Fiksi']);
        $otherCategory = Category::create(['name' => 'Bisnis']);
        $this->createBook($category, 'Atomic Habits', 'James Clear');
        $this->createBook($otherCategory, 'Habit Tracker', 'Penulis Lain');
        $this->createBook($category, 'Novel Baru', 'James Clear');

        $response = $this->getJson('/api/books?search=HABIT&category_id='.$category->id);

        $response->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.title', 'Atomic Habits')
            ->assertJsonPath('data.0.cover_url', null);
    }

    public function test_books_response_contains_pagination_links_and_metadata(): void
    {
        $category = Category::create(['name' => 'Fiksi']);
        $this->createBook($category, 'Buku Satu', 'Penulis');
        $this->createBook($category, 'Buku Dua', 'Penulis');
        $this->createBook($category, 'Buku Tiga', 'Penulis');

        $response = $this->getJson('/api/books?per_page=2&page=2');

        $response->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('meta.current_page', 2)
            ->assertJsonPath('meta.per_page', 2)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonPath('links.next', null);
    }

    public function test_per_page_is_clamped_to_a_positive_limit(): void
    {
        $category = Category::create(['name' => 'Fiksi']);
        $this->createBook($category, 'Buku Satu', 'Penulis');
        $this->createBook($category, 'Buku Dua', 'Penulis');

        $response = $this->getJson('/api/books?per_page=0');

        $response->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('meta.per_page', 1);
    }

    public function test_admin_can_upload_and_replace_a_book_cover(): void
    {
        Storage::fake('public');
        $book = $this->createBook(Category::create(['name' => 'Fiksi']), 'Buku', 'Penulis');
        $admin = User::factory()->create();
        $admin->forceFill(['role' => 'admin'])->save();

        $firstResponse = $this->actingAs($admin)->post('/api/books/'.$book->id.'/cover', [
            'cover' => UploadedFile::fake()->image('cover.jpg'),
        ], ['Accept' => 'application/json']);
        $firstPath = $firstResponse->json('data.cover_url');

        $firstResponse->assertOk()
            ->assertJsonPath('data.cover_url', '/storage/'.$book->fresh()->cover);
        Storage::disk('public')->assertExists($book->fresh()->cover);

        $secondResponse = $this->post('/api/books/'.$book->id.'/cover', [
            'cover' => UploadedFile::fake()->image('replacement.jpg'),
        ], ['Accept' => 'application/json']);

        $secondResponse->assertOk();
        Storage::disk('public')->assertMissing(str_replace('/storage/', '', $firstPath));
        Storage::disk('public')->assertExists($book->fresh()->cover);
    }

    public function test_customer_cannot_upload_a_book_cover(): void
    {
        Storage::fake('public');
        $book = $this->createBook(Category::create(['name' => 'Fiksi']), 'Buku', 'Penulis');
        $customer = User::factory()->create();

        $this->actingAs($customer)
            ->post('/api/books/'.$book->id.'/cover', [
                'cover' => UploadedFile::fake()->image('cover.jpg'),
            ], ['Accept' => 'application/json'])
            ->assertForbidden();

        $this->assertNull($book->fresh()->cover);
    }

    public function test_invalid_cover_upload_is_rejected(): void
    {
        $book = $this->createBook(Category::create(['name' => 'Fiksi']), 'Buku', 'Penulis');
        $admin = User::factory()->create();
        $admin->forceFill(['role' => 'admin'])->save();

        $this->actingAs($admin)
            ->post('/api/books/'.$book->id.'/cover', [
                'cover' => UploadedFile::fake()->create('cover.txt', 10, 'text/plain'),
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('cover');

        $this->assertNull($book->fresh()->cover);
    }

    public function test_deleting_a_book_also_deletes_its_cover(): void
    {
        Storage::fake('public');
        $book = $this->createBook(Category::create(['name' => 'Fiksi']), 'Buku', 'Penulis');
        $book->update(['cover' => 'covers/book.jpg']);
        Storage::disk('public')->put($book->cover, 'image');
        $admin = User::factory()->create();
        $admin->forceFill(['role' => 'admin'])->save();

        $this->actingAs($admin)->deleteJson('/api/books/'.$book->id)->assertNoContent();

        Storage::disk('public')->assertMissing('covers/book.jpg');
        $this->assertModelMissing($book);
    }

    private function createBook(Category $category, string $title, string $author): Book
    {
        return Book::create([
            'category_id' => $category->id,
            'title' => $title,
            'author' => $author,
            'price' => 10000,
            'stock' => 5,
        ]);
    }
}
